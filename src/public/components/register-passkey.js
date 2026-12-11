import { ConfigurationContext } from "../context/configuration.js";
import { get } from "../utils/api.js";
import { afterLogin, useTitle } from "../utils/utils.js";
import BrandHeader from "./brand-header.js";
import PasskeyIcon from "./passkey-icon.js";
import {
  dismissPasskeyPrompt,
  isWebAuthnSupported,
  registerPasskey,
  setBrowserPasskeyHint,
} from "../utils/webauthn.js";

export default function RegisterPasskey() {
  const configuration = React.useContext(ConfigurationContext);

  const [loading, setLoading] = React.useState(true);
  const [submitting, setSubmitting] = React.useState(false);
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
      <BrandHeader
        inlineBrand={true}
        title={i18next.t("heading.register-passkey")}
        subtitle={i18next.t("message.register-passkey")}
      >
        <div className="passkey-badge" aria-hidden="true">
          <PasskeyIcon size={22} />
        </div>
      </BrandHeader>

      <div className="form-error-message" role="alert">
        {errorMessage}
      </div>

      <div className="form-actions">
        <button type="button" disabled={submitting} onClick={handleCreate} className="button">
          {submitting ? <span className="button-spinner" aria-hidden="true" /> : <PasskeyIcon size={18} />}
          <span>{i18next.t("button.create-passkey")}</span>
        </button>
        <button type="button" disabled={submitting} onClick={handleSkip} className="button outline">
          {i18next.t("button.skip-for-now")}
        </button>
      </div>
    </div>
  );
}
