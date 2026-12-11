import { ConfigurationContext } from "../context/configuration.js";
import { ThemeContext } from "../context/theme.js";
import {
  prepareAuthorizationParams,
  getPlaceholder,
  isEmail,
  useTitle,
  afterLogin,
  humanReadableToSnakeCase,
} from "../utils/utils.js";
import { get, post } from "../utils/api.js";
import BrandHeader from "./brand-header.js";
import PasswordInput from "./password-input.js";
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
  const [isLoggedIn, setIsLoggedIn] = React.useState(false);
  const conditionalAbortRef = React.useRef(null);

  const passkeyAvailable = Boolean(configuration["passkey.enabled"] && isWebAuthnSupported());
  const googleSsoEnabled = Boolean(configuration["user.account-creation.sso.google.enabled"]);
  const rawTagline = configuration["content.app-tagline"];
  const tagline = rawTagline && rawTagline !== "Your tagline here." ? rawTagline : "";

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
        <BrandHeader title="" inlineBrand={true} subtitle={tagline} />
        <div className="alert-card alert-error" role="alert">
          <svg
            className="alert-card-icon"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          <span>{pkceWarning}</span>
        </div>
      </div>
    );
  }

  return (
    <form className="form" onSubmit={login}>
      <BrandHeader title={i18next.t("heading.login")} inlineBrand={true} subtitle={tagline} />

      <div className="form-fields">
        <div className="form-group">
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

        <div className="form-group">
          <div className="form-label-row">
            <label htmlFor="password">{i18next.t("field.label.password")}</label>
            {configuration["privilege.can-reset-password"] && (
              <a
                href={"/get-code" + window.location.search}
                className="label-link forgot-password-link"
                aria-label="Forgot Password?"
              >
                {i18next.t("link.forgot-password")}
              </a>
            )}
          </div>
          <PasswordInput
            id="password"
            ariaLabel="Password"
            placeholder={getPlaceholder("********", configuration)}
            minLength="8"
            autoComplete="current-password"
            required={true}
          />
        </div>
      </div>

      <div className="form-error-message" role="alert">
        {errorMessage}
      </div>

      <div className="form-actions">
        <button type="submit" disabled={submitting} className="button">
          {submitting && <span className="button-spinner" aria-hidden="true" />}
          <span>{submitButtonText}</span>
        </button>

        {(passkeyAvailable || googleSsoEnabled) && (
          <div className="form-divider">{i18next.t("divider.or", { defaultValue: "or" })}</div>
        )}

        {passkeyAvailable && (
          <button type="button" disabled={submitting} onClick={handlePasskeyClick} className="button outline">
            <PasskeyIcon size={18} />
            <span>{i18next.t("button.signin.passkey")}</span>
          </button>
        )}

        {googleSsoEnabled && (
          <button type="button" disabled={submitting} onClick={handleSSOClick} className="button outline">
            <img src={`/images/google-icon-${theme === "light" ? "black" : "white"}.svg`} alt="" height="18" />
            <span>{i18next.t("button.signin.google")}</span>
          </button>
        )}
      </div>

      {configuration["privilege.can-create-account"] && (
        <div className="page-links">
          <a href={"/signup" + window.location.search} className="page-link signup-link" aria-label="Sign Up">
            {i18next.t("link.create-account")}
          </a>
        </div>
      )}
    </form>
  );
}
