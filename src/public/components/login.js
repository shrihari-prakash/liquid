import { ConfigurationContext } from "../context/configuration.js";
import { ThemeContext } from "../context/theme.js";
import {
  prepareAuthorizationParams,
  getPlaceholder,
  isEmail,
  useTitle,
  uuidv4,
  errorTextTimeout,
  afterLogin,
  humanReadableToSnakeCase,
} from "../utils/utils.js";
import { get, post } from "../utils/api.js";
import PasskeyIcon from "./passkey-icon.js";
import {
  completeAuthFlow,
  hasBrowserPasskeyHint,
  isWebAuthnSupported,
  loginWithPasskey,
  setBrowserPasskeyHint,
} from "../utils/webauthn.js";

export default function Login() {
  const submitButtonText = i18next.t("button.login");

  const configuration = React.useContext(ConfigurationContext);
  const theme = React.useContext(ThemeContext);

  const [errorMessage, setErrorMessage] = React.useState("");
  const [pkceWarning, setPkceWarning] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [miniIconLoaded, setMiniIconLoaded] = React.useState(false);
  const [existingSession, setExistingSession] = React.useState(null);
  const [isLoggedIn, setIsLoggedIn] = React.useState(false);
  const conditionalAbortRef = React.useRef(null);

  const appName = configuration["content.app-name"];
  const passkeyAvailable = Boolean(configuration["passkey.enabled"] && isWebAuthnSupported());

  React.useEffect(() => useTitle(configuration["content.app-name"], i18next.t("title.login")), []);

  React.useEffect(() => {
    (async () => {
      const authParams = prepareAuthorizationParams(configuration);
      const urlParams = new URLSearchParams(window.location.search);
      const hasCodeChallenge = Boolean(urlParams.get("code_challenge") || urlParams.get("codeChallenge"));
      if (authParams.client_id) {
        try {
          const clientResult = await get(`/client/${authParams.client_id}`);
          if (clientResult.ok && clientResult.data?.data?.client) {
            const client = clientResult.data.data.client;
            const requiresPKCE = Boolean(client.isPublic || configuration["oauth.authorization.require-pkce"]);
            if (requiresPKCE && !hasCodeChallenge) {
              setPkceWarning(i18next.t("error.pkce-missing-warning"));
            }
          }
        } catch (e) {
          console.error("Error fetching client info", e);
        }
      }
      if (configuration["privilege.can-use-existing-session-in-login"]) {
        const response = await fetch("/user/session-state");
        if (response.ok) {
          setIsLoggedIn(true);
          console.log("Bypassing login screen due to an existing session...");
          onLogin({ bypassPasskeyPrompt: true });
          return;
        }
      }
      const ssoToken = urlParams.get("ssoToken");
      if (ssoToken) {
        setIsLoggedIn(true);
        onSSOComplete(ssoToken);
        return;
      }
      const startConditionalMediation = async () => {
        if (typeof PublicKeyCredential.isConditionalMediationAvailable !== "function") {
          return;
        }
        try {
          const canAutofill = await PublicKeyCredential.isConditionalMediationAvailable();
          if (canAutofill) {
            const controller = new AbortController();
            conditionalAbortRef.current = controller;
            const result = await loginWithPasskey({ mediation: "conditional", signal: controller.signal });
            if (result.ok) {
              onLogin({ ...result.data.data, usedPasskey: true });
            }
          }
        } catch (e) {
          if (e?.name !== "AbortError") {
            console.debug("Conditional passkey mediation ended:", e?.name || e);
          }
        }
      };

      if (configuration["passkey.enabled"] && isWebAuthnSupported()) {
        if (hasBrowserPasskeyHint()) {
          try {
            const controller = new AbortController();
            conditionalAbortRef.current = controller;
            const result = await loginWithPasskey({ signal: controller.signal });
            if (result.ok) {
              onLogin({ ...result.data.data, usedPasskey: true });
              return;
            }
            if (result.status === 401) {
              setBrowserPasskeyHint(false);
            }
          } catch (e) {
            if (e?.name === "AbortError") {
              return;
            }
            if (e?.name !== "NotAllowedError") {
              console.debug("Auto passkey login skipped:", e?.name || e);
            }
          }
        }
        await startConditionalMediation();
      }
    })();
    return () => {
      conditionalAbortRef.current?.abort();
    };
  }, []);

  const onSubmitError = (props) => {
    setErrorMessage(props.errorText);
  };

  function onFieldError({ response }) {
    let errorField = response.error.additionalInfo.errors[0].path;
    errorField = errorField.charAt(0).toUpperCase() + errorField.slice(1);
    onSubmitError({ errorText: "Invalid " + errorField });
    return;
  }

  async function onLogin(data) {
    console.log("Login successful", data);
    if (data["2faEnabled"]) {
      const urlParams = new URLSearchParams(window.location.search);
      urlParams.set("target", data.userInfo._id);
      urlParams.set("session_hash", data.sessionHash);
      window.location = `/2fa?${urlParams.toString()}`;
    } else if (data.bypassPasskeyPrompt) {
      afterLogin(configuration);
    } else {
      completeAuthFlow(data, configuration);
    }
  }

  async function login(event) {
    event.preventDefault();
    conditionalAbortRef.current?.abort();
    setErrorMessage("");
    const username = document.getElementById("username").value;
    const password = document.getElementById("password").value;
    setSubmitting(true);
    const data = { password, userAgent: window.navigator.userAgent };
    if (isEmail(username)) {
      data.email = username;
    } else {
      data.username = username;
    }
    try {
      const result = await post("/user/login", data);
      if (result.ok) {
        onLogin(result.data.data);
      } else {
        if (result.error.error === "RateLimitError") {
          onSubmitError({ errorText: i18next.t("error.too-many-retries") });
          return;
        }
        if (result.error.error === "ResourceNotActive") {
          onSubmitError({ errorText: i18next.t("error.account-not-verified") });
          return;
        }
        if (result.status === 400 && result.error.additionalInfo) {
          return onFieldError({ response: result });
        }
        onSubmitError({ errorText: i18next.t("error.invalid-login") });
      }
    } finally {
      setSubmitting(false);
    }
  }

  const handlePasskeyClick = async (event) => {
    event.preventDefault();
    conditionalAbortRef.current?.abort();
    setErrorMessage("");
    setSubmitting(true);
    try {
      const result = await loginWithPasskey();
      if (result.ok) {
        onLogin({ ...result.data.data, usedPasskey: true });
      } else {
        console.error("Passkey login failed:", result.status, result.error);
        if (result.status === 401) {
          setBrowserPasskeyHint(false);
        }
        if (result.error?.error === "RateLimitError") {
          onSubmitError({ errorText: i18next.t("error.too-many-retries") });
        } else if (result.error?.error === "ResourceNotActive") {
          onSubmitError({ errorText: i18next.t("error.account-not-verified") });
        } else {
          onSubmitError({ errorText: i18next.t("error.passkey-failed") });
        }
      }
    } catch (e) {
      if (e?.name !== "AbortError") {
        console.error("Passkey WebAuthn error:", e);
      }
      if (e?.name !== "NotAllowedError" && e?.name !== "AbortError") {
        onSubmitError({ errorText: i18next.t("error.passkey-failed") });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSSOClick = (event) => {
    event.preventDefault();
    const authorizationParams = prepareAuthorizationParams(configuration);
    const appName = humanReadableToSnakeCase(configuration["content.app-name"]);
    sessionStorage.setItem(`${appName}.authorization-params`, JSON.stringify(authorizationParams));
    const params = new URLSearchParams({ type: "login" });
    window.location = `/sso/google?${params.toString()}`;
  };

  const onSSOComplete = async (ssoToken) => {
    console.log("SSO Complete");
    const appName = humanReadableToSnakeCase(configuration["content.app-name"]);
    let authParams = sessionStorage.getItem(`${appName}.authorization-params`);
    try {
      authParams = JSON.parse(authParams);
      console.log("Authorization params", authParams);
      const urlParams = new URLSearchParams(window.location.search);
      const authorizationParams = new URLSearchParams(authParams);
      for (const [key, value] of authorizationParams) {
        urlParams.set(key, value);
      }
      console.log("URL Params", urlParams.toString());
      urlParams.delete("ssoToken");
      window.history.replaceState({}, "", `${window.location.pathname}?${urlParams.toString()}`);
    } catch (e) {
      console.error("Failed to parse authorization params", e);
    }
    const result = await post(
      "/sso/google/success",
      {
        ssoToken: ssoToken,
        userAgent: window.navigator.userAgent,
      },
      { json: true },
    );
    if (result.ok) {
      completeAuthFlow(result.data.data, configuration);
    } else {
      setIsLoggedIn(false);
      onSubmitError({ errorText: i18next.t("error.invalid-login") });
    }
  };

  if (isLoggedIn) {
    return (
      <div className="form-loader">
        <div className="spinner"></div>
      </div>
    );
  }

  if (pkceWarning) {
    return (
      <div className="form">
        <div className="noselect">
          <h3>
            {configuration[`assets.header-icon-${theme}`] ? (
              <div className="app-icon-header">
                <div style={{ display: miniIconLoaded ? "none" : "block" }} className="spinner" />
                <img
                  style={{ display: miniIconLoaded ? "block" : "none" }}
                  onLoad={() => setMiniIconLoaded(true)}
                  alt={appName}
                  src={configuration[`assets.header-icon-${theme}`]}
                />
              </div>
            ) : (
              <strong className="app-name">{appName}</strong>
            )}
          </h3>
          <p className="app-tagline">{configuration["content.app-tagline"]}</p>
        </div>
        <div style={{ padding: "1.25rem", margin: "1.5rem 0", backgroundColor: "rgba(239, 68, 68, 0.1)", borderRadius: "8px", border: "1px solid rgba(239, 68, 68, 0.2)" }}>
          <p style={{ color: "#f87171", fontSize: "13px", lineHeight: "1.6", margin: 0, textAlign: "center" }}>
            {pkceWarning}
          </p>
        </div>
      </div>
    );
  }

  return (
    <form className="form" onSubmit={login}>
      <div className="noselect">
        <h3>
          {i18next.t("heading.login")}&nbsp;
          {configuration[`assets.header-icon-${theme}`] ? (
            <div className="app-icon-header">
              <div style={{ display: miniIconLoaded ? "none" : "block" }} className="spinner" />
              <img
                style={{ display: miniIconLoaded ? "block" : "none" }}
                onLoad={() => setMiniIconLoaded(true)}
                alt={appName}
                src={configuration[`assets.header-icon-${theme}`]}
              />
            </div>
          ) : (
            <strong className="app-name">{appName}</strong>
          )}
        </h3>
        <p className="app-tagline">{configuration["content.app-tagline"]}</p>
      </div>
      <div className="form-group first">
        <label className="noselect" htmlFor="username">
          {i18next.t("field.label.username-or-email")}
        </label>
        <input
          type="text"
          className="form-control"
          aria-label="Username or Email"
          aria-required="true"
          placeholder={getPlaceholder(i18next.t("field.placeholder.username-or-email"), configuration)}
          minLength="6"
          autoComplete="username webauthn"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck="false"
          id="username"
          required
        />
      </div>
      <div className="form-group last">
        <label htmlFor="password">{i18next.t("field.label.password")}</label>
        <input
          type="password"
          className="form-control"
          aria-label="Password"
          aria-required="true"
          placeholder={getPlaceholder("********", configuration)}
          minLength="8"
          autoComplete="current-password"
          id="password"
          required
        />
      </div>
      <div className="page-links">
        {configuration["privilege.can-create-account"] && (
          <span className="page-link">
            <a href={"/signup" + window.location.search} className="page-link signup-link" aria-label="Sign Up">
              {i18next.t("link.create-account")}
            </a>
          </span>
        )}
        {configuration["privilege.can-reset-password"] && (
          <span className="page-link">
            <a
              href={"/get-code" + window.location.search}
              className="page-link forgot-password-link"
              aria-label="Forgot Password?"
            >
              {i18next.t("link.forgot-password")}
            </a>
          </span>
        )}
      </div>
      <div className="flex flex-col gap">
        <input type="submit" disabled={submitting} className="button" value={submitButtonText} />
        {passkeyAvailable && (
          <button type="button" disabled={submitting} onClick={handlePasskeyClick} className="button outline">
            <PasskeyIcon />
            {i18next.t("button.signin.passkey")}
          </button>
        )}
        {configuration["user.account-creation.sso.google.enabled"] && (
          <a onClick={handleSSOClick} className="ghost-link">
            <button type="button" disabled={submitting} className={"button outline"}>
              <img src={`/images/google-icon-${theme === "light" ? "black" : "white"}.svg`} alt="Google" height="20" />
              {i18next.t("button.signin.google")}
            </button>
          </a>
        )}
      </div>
      <div className="form-error-message">{errorMessage}</div>
    </form>
  );
}
