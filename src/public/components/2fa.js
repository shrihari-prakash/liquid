import { ConfigurationContext } from "../context/configuration.js";
import { useTitle } from "../utils/utils.js";
import { post } from "../utils/api.js";
import { completeAuthFlow } from "../utils/webauthn.js";
import BrandHeader from "./brand-header.js";
import OtpInput from "./otp-input.js";

export default function TwoFactorAuthentication() {
  const submitButtonText = i18next.t("button.submit");

  const configuration = React.useContext(ConfigurationContext);

  const [errorMessage, setErrorMessage] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => useTitle(configuration["content.app-name"], i18next.t("title.2fa")), []);

  const onSubmitError = (props) => {
    setErrorMessage(props.errorText);
  };

  async function submit2fa(event) {
    event.preventDefault();
    setErrorMessage("");
    const code = document.getElementById("code").value;
    const urlParams = new URLSearchParams(window.location.search);
    const target = urlParams.get("target");
    const sessionHash = urlParams.get("session_hash");
    setSubmitting(true);
    try {
      const result = await post("/user/do-2fa", { target, code, sessionHash });
      if (result.ok) {
        completeAuthFlow(result.data.data, configuration);
      } else {
        onSubmitError({ errorText: i18next.t("error.invalid-code") });
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="form" onSubmit={submit2fa}>
      <BrandHeader title={i18next.t("heading.2fa")} subtitle={i18next.t("message.enter-login-code")} />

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

      <div className="form-actions">
        <button type="submit" disabled={submitting} className="button">
          {submitting && <span className="button-spinner" aria-hidden="true" />}
          <span>{submitButtonText}</span>
        </button>
      </div>

      <div className="page-links">
        <a href={"/login" + window.location.search} className="page-link" aria-label="Login">
          {i18next.t("link.login-minimal")}
        </a>
      </div>
    </form>
  );
}
