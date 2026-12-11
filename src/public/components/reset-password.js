import { ConfigurationContext } from "../context/configuration.js";
import { getPlaceholder, useTitle } from "../utils/utils.js";
import { post } from "../utils/api.js";
import BrandHeader from "./brand-header.js";
import OtpInput from "./otp-input.js";
import PasswordInput from "./password-input.js";

export default function ResetPassword() {
  const submitButtonText = i18next.t("button.change-password");

  const configuration = React.useContext(ConfigurationContext);

  const [errorMessage, setErrorMessage] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => useTitle(configuration["content.app-name"], i18next.t("title.reset-password")), []);

  const onSubmitError = (props) => {
    setErrorMessage(props.errorText);
  };

  async function resetPassword(event) {
    event.preventDefault();
    setErrorMessage("");

    const code = document.getElementById("code").value;
    const password = document.getElementById("password").value;
    const urlParams = new URLSearchParams(window.location.search);
    const target = urlParams.get("target");
    setSubmitting(true);
    try {
      const result = await post("/user/reset-password", { target, code, password });
      if (result.ok) {
        window.location = `/login${window.location.search}`;
      } else {
        onSubmitError({ errorText: i18next.t("error.invalid-code") });
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (!configuration["privilege.can-reset-password"]) {
    return null;
  }

  return (
    <form className="form" onSubmit={resetPassword}>
      <BrandHeader
        title={i18next.t("heading.reset-password")}
        subtitle={i18next.t("message.reset-password-instructions")}
      />

      <div className="form-fields">
        <div className="form-group">
          <label htmlFor="code">{i18next.t("field.label.verification-code")}</label>
          <OtpInput length={6} id="code" />
        </div>

        <div className="form-group">
          <label htmlFor="password">{i18next.t("field.label.new-password")}</label>
          <PasswordInput
            id="password"
            ariaLabel="Password"
            placeholder={getPlaceholder(i18next.t("field.placeholder.new-password"), configuration)}
            minLength="8"
            autoComplete="new-password"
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
      </div>

      <div className="page-links">
        <a href={"/login" + window.location.search} className="page-link" aria-label="Login">
          {i18next.t("link.login-minimal")}
        </a>
      </div>
    </form>
  );
}
