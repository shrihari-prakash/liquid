import { ConfigurationContext } from "../context/configuration.js";
import { ThemeContext } from "../context/theme.js";
import { get } from "../utils/api.js";
import { afterLogin, useTitle } from "../utils/utils.js";
import PasskeyIcon from "./passkey-icon.js";
import {
  dismissPasskeyPrompt,
  isWebAuthnSupported,
  registerPasskey,
  setBrowserPasskeyHint,
} from "../utils/webauthn.js";

export default function RegisterPasskey() {
  const configuration = React.useContext(ConfigurationContext);
  const theme = React.useContext(ThemeContext);

  const [loading, setLoading] = React.useState(true);
  const [submitting, setSubmitting] = React.useState(false);
  const [miniIconLoaded, setMiniIconLoaded] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState("");
  const [userId, setUserId] = React.useState(null);

  const appName = configuration["content.app-name"];

  React.useEffect(() => useTitle(appName, i18next.t("title.register-passkey")), []);

  React.useEffect(() => {
    (async () => {
      if (!configuration["passkey.enabled"] || !isWebAuthnSupported()) {
        afterLogin(configuration);
        return;
      }
      const res = await get("/user/session-state");
      if (!res.ok || !res.data?.data?.userInfo?._id) {
        console.warn("Session not active on /register-passkey, redirecting to /login:", res.status, res.error);
        window.location = `/login${window.location.search}`;
        return;
      }
      setUserId(res.data.data.userInfo._id);
      setLoading(false);
    })();
  }, []);

  const handleCreate = async () => {
    setErrorMessage("");
    setSubmitting(true);
    try {
      const result = await registerPasskey();
      if (result.ok) {
        setBrowserPasskeyHint(true);
        afterLogin(configuration);
      } else {
        console.error("Passkey registration failed:", result.status, result.error);
        setErrorMessage(i18next.t("error.passkey-register-failed"));
      }
    } catch (e) {
      if (e?.name !== "AbortError") {
        console.error("Passkey registration error:", e);
      }
      if (e?.name !== "NotAllowedError" && e?.name !== "AbortError") {
        setErrorMessage(i18next.t("error.passkey-register-failed"));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSkip = () => {
    dismissPasskeyPrompt(userId);
    afterLogin(configuration);
  };

  if (loading) {
    return (
      <div className="form-loader">
        <div className="spinner"></div>
      </div>
    );
  }

  return (
    <div className="form">
      <div className="noselect">
        <h3>
          {i18next.t("heading.register-passkey")}&nbsp;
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
        <p className="app-tagline">{i18next.t("message.register-passkey")}</p>
      </div>
      <div className="page-links"></div>
      <div className="flex flex-col gap">
        <button type="button" disabled={submitting} onClick={handleCreate} className="button">
          <PasskeyIcon />
          {i18next.t("button.create-passkey")}
        </button>
        <button type="button" disabled={submitting} onClick={handleSkip} className="button outline">
          {i18next.t("button.skip-for-now")}
        </button>
      </div>
      <div className="form-error-message">{errorMessage}</div>
    </div>
  );
}
