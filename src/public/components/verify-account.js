import { ConfigurationContext } from "../context/configuration.js";
import { useTitle } from "../utils/utils.js";
import { get } from "../utils/api.js";
import BrandHeader from "./brand-header.js";
import OtpInput from "./otp-input.js";

const RESEND_COOLDOWN = 30;

export default function VerifyAccount() {
  const submitButtonText = i18next.t("button.verify");

  const configuration = React.useContext(ConfigurationContext);

  const [errorMessage, setErrorMessage] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [countdown, setCountdown] = React.useState(RESEND_COOLDOWN);
  const [resendStatus, setResendStatus] = React.useState("");

  React.useEffect(() => useTitle(configuration["content.app-name"], i18next.t("title.verify-account")), []);

  React.useEffect(() => {
    if (countdown <= 0) return;
    const timer = setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [countdown]);

  const onSubmitError = (props) => {
    setErrorMessage(props.errorText);
  };

  async function verifyAccount(event) {
    event.preventDefault();
    setErrorMessage("");

    const code = document.getElementById("code").value;
    const urlParams = new URLSearchParams(window.location.search);
    const target = urlParams.get("target");
    setSubmitting(true);
    try {
      const result = await get("/user/verify-email", { target, code });
      if (result.ok) {
        window.location = `/login${window.location.search}`;
      } else {
        onSubmitError({ errorText: i18next.t("error.invalid-code") });
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function resendCode(event) {
    event.preventDefault();
    setResendStatus("");
    const urlParams = new URLSearchParams(window.location.search);
    const target = urlParams.get("target");
    try {
      const result = await get("/user/resend-verification", { target });
      if (result.ok) {
        setResendStatus(i18next.t("message.verification-resent"));
      } else {
        setResendStatus(i18next.t("error.resend-failed"));
      }
    } catch {
      setResendStatus(i18next.t("error.resend-failed"));
    }
    setCountdown(RESEND_COOLDOWN);
  }

  if (!configuration["user.account-creation.require-email-verification"]) {
    return null;
  }

  return (
    <form className="form" onSubmit={verifyAccount}>
      <BrandHeader
        title={i18next.t("heading.verify-account")}
        subtitle={i18next.t("message.verification-instructions")}
      />

      <div className="form-fields">
        <div className="form-group">
          <label className="noselect" htmlFor="code">
            {i18next.t("field.label.verification-code")}
          </label>
          <OtpInput length={6} id="code" />
        </div>
      </div>

      <div className="form-error-message" role="alert">
        {errorMessage}
      </div>

      {resendStatus && (
        <div className="form-success-message" role="status">
          {resendStatus}
        </div>
      )}

      <div className="form-actions">
        <button type="submit" disabled={submitting} className="button">
          {submitting && <span className="button-spinner" aria-hidden="true" />}
          <span>{submitButtonText}</span>
        </button>
      </div>

      <div className="page-links">
        {countdown > 0 ? (
          <span className="resend-countdown">{i18next.t("message.resend-code-in", { seconds: countdown })}</span>
        ) : (
          <a href="#" className="page-link" onClick={resendCode}>
            {i18next.t("link.resend-code")}
          </a>
        )}
      </div>
    </form>
  );
}
