import { ConfigurationContext } from "../context/configuration.js";
import { getPlaceholder, useTitle } from "../utils/utils.js";
import { get } from "../utils/api.js";
import BrandHeader from "./brand-header.js";

export default function GetCode() {
  const submitButtonText = i18next.t("button.get-code");

  const configuration = React.useContext(ConfigurationContext);

  const [errorMessage, setErrorMessage] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => useTitle(configuration["content.app-name"], i18next.t("title.verify-your-identity")), []);

  const onSubmitError = (props) => {
    setErrorMessage(props.errorText);
  };

  function onFieldError({ response }) {
    let errorField = response.error.additionalInfo.errors[0].path;
    errorField = errorField.charAt(0).toUpperCase() + errorField.slice(1);
    onSubmitError({ errorText: i18next.t("error.invalid-field", { field_name: errorField }) });
  }

  async function getCode(event) {
    event.preventDefault();
    setErrorMessage("");

    const email = document.getElementById("email").value.trim();
    setSubmitting(true);
    try {
      const result = await get("/user/code", { email });
      if (result.ok) {
        const urlParams = new URLSearchParams(window.location.search);
        urlParams.set("target", result.data.data.target);
        window.location = `/reset-password?${urlParams.toString()}`;
      } else {
        if (result.error?.additionalInfo && result.status === 400) {
          return onFieldError({ response: result });
        }
        onSubmitError({ errorText: i18next.t("error.invalid-login") });
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (!configuration["privilege.can-reset-password"]) {
    return null;
  }

  return (
    <form className="form" onSubmit={getCode}>
      <BrandHeader
        title={i18next.t("heading.verify-your-identity")}
        subtitle={i18next.t("message.recover-instructions")}
      />

      <div className="form-fields">
        <div className="form-group">
          <label className="noselect" htmlFor="email">
            {i18next.t("field.label.email")}
          </label>
          <input
            type="email"
            className="form-control"
            aria-label="Email"
            aria-required="true"
            placeholder={getPlaceholder(i18next.t("field.placeholder.email"), configuration)}
            minLength="8"
            autoComplete="email"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck="false"
            id="email"
            required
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
