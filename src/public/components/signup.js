import { ConfigurationContext } from "../context/configuration.js";
import { ThemeContext } from "../context/theme.js";
import { countryCodes } from "../utils/country-codes.js";
import {
  getPlaceholder,
  humanReadableToSnakeCase,
  prepareAuthorizationParams,
  useTitle,
} from "../utils/utils.js";
import { post } from "../utils/api.js";
import BrandHeader from "./brand-header.js";
import PasswordInput from "./password-input.js";

export default function SignUp() {
  const submitButtonText = i18next.t("button.signup");

  const configuration = React.useContext(ConfigurationContext);
  const theme = React.useContext(ThemeContext);

  const [errorMessage, setErrorMessage] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  const termsAndConditions = configuration["content.terms-and-conditions-url"];
  const privacyPolicy = configuration["content.privacy-policy-url"];
  const googleSsoEnabled = Boolean(configuration["user.account-creation.sso.google.enabled"]);
  const rawTagline = configuration["content.app-tagline"];
  const tagline = rawTagline && rawTagline !== "Your tagline here." ? rawTagline : "";

  React.useEffect(() => useTitle(configuration["content.app-name"], i18next.t("title.signup")), []);

  const onSubmitError = (props) => {
    setErrorMessage(props.errorText);
  };

  function onFieldError({ response }) {
    let errorField = response.error.additionalInfo.errors[0].path;
    errorField = errorField.charAt(0).toUpperCase() + errorField.slice(1);
    onSubmitError({ errorText: i18next.t("error.invalid-field", { field_name: errorField }) });
  }

  async function signup(event) {
    event.preventDefault();
    setErrorMessage("");
    const username = document.getElementById("username").value.trim();
    const firstName = document.getElementById("firstName").value.trim();
    const lastName = document.getElementById("lastName").value.trim();
    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value;
    const user = {
      username,
      password,
      firstName,
      lastName,
      email,
    };
    if (configuration["privilege.can-use-phone-number"]) {
      const phone = document.getElementById("phone").value.trim();
      const phoneCountryCode = document.getElementById("phoneCountryCode").value;
      if (phone) {
        user.phone = phone;
        if (phoneCountryCode) {
          user.phoneCountryCode = phoneCountryCode;
        }
      }
    }
    if (configuration["user.account-creation.enable-invite-only"]) {
      user.inviteCode = document.getElementById("inviteCode").value.trim();
    }
    setSubmitting(true);
    try {
      const result = await post("/user/create", user);
      if (result.ok) {
        console.log(result.data);
        if (configuration["user.account-creation.require-email-verification"]) {
          const urlParams = new URLSearchParams(window.location.search);
          urlParams.set("target", result.data.data.user._id);
          window.location = `/verify-account?${urlParams.toString()}`;
        } else {
          window.location = `/login${window.location.search}`;
        }
      } else {
        if (result.error.error === "RateLimitError") {
          onSubmitError({ errorText: i18next.t("error.too-many-requests") });
          return;
        }
        if (result.status === 400 && result.error.additionalInfo) {
          return onFieldError({ response: result });
        }
        if (result.status === 400 && result.error.error === "BadEmailDomain") {
          return onSubmitError({ errorText: i18next.t("error.bad-email-domain") });
        }
        if (result.status === 409) {
          if (result.error.additionalInfo.duplicateFields.includes("username")) {
            return onSubmitError({ errorText: i18next.t("error.duplicate-username") });
          }
          return onSubmitError({ errorText: i18next.t("error.duplicate-account") });
        }
        if (result.status === 429) {
          return onSubmitError({ errorText: i18next.t("error.too-many-requests") });
        }
        onSubmitError({ errorText: i18next.t("error.signup-error") });
      }
    } finally {
      setSubmitting(false);
    }
  }

  const handleSSOClick = (event) => {
    event.preventDefault();
    const authorizationParams = prepareAuthorizationParams(configuration);
    const appName = humanReadableToSnakeCase(configuration["content.app-name"]);
    sessionStorage.setItem(`${appName}.authorization-params`, JSON.stringify(authorizationParams));
    const params = new URLSearchParams({ type: "signup" });
    window.location = `/sso/google?${params.toString()}`;
  };

  if (!configuration["privilege.can-create-account"]) {
    return null;
  }

  return (
    <form className="form form-wide" onSubmit={signup}>
      <BrandHeader title={i18next.t("heading.signup")} subtitle={tagline} />

      <div className="form-fields">
        <div className="form-row">
          <div className="form-group">
            <label className="noselect" htmlFor="firstName">
              {i18next.t("field.label.first-name")}
            </label>
            <input
              type="text"
              className="form-control"
              aria-label="First Name"
              aria-required="true"
              placeholder={getPlaceholder(i18next.t("field.placeholder.first-name"), configuration)}
              minLength="1"
              autoComplete="given-name"
              autoCorrect="off"
              autoCapitalize="words"
              spellCheck="false"
              id="firstName"
              required
            />
          </div>

          <div className="form-group">
            <label className="noselect" htmlFor="lastName">
              {i18next.t("field.label.last-name")}
            </label>
            <input
              type="text"
              className="form-control"
              aria-label="Last Name"
              aria-required="true"
              placeholder={getPlaceholder(i18next.t("field.placeholder.last-name"), configuration)}
              minLength="1"
              autoComplete="family-name"
              autoCorrect="off"
              autoCapitalize="words"
              spellCheck="false"
              id="lastName"
              required
            />
          </div>
        </div>

        <div className="form-group">
          <label className="noselect" htmlFor="username">
            {i18next.t("field.label.username")}
          </label>
          <input
            type="text"
            className="form-control"
            placeholder={getPlaceholder(i18next.t("field.placeholder.username"), configuration)}
            minLength="6"
            aria-label="Username"
            aria-required="true"
            autoComplete="username"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck="false"
            id="username"
            required
          />
        </div>

        {configuration["user.account-creation.enable-invite-only"] && (
          <div className="form-group">
            <label className="noselect" htmlFor="inviteCode">
              {i18next.t("field.label.invite-code")}
            </label>
            <input
              type="text"
              className="form-control"
              aria-label="Invite Code"
              aria-required="true"
              placeholder={getPlaceholder(i18next.t("field.placeholder.invite-code"), configuration)}
              spellCheck="false"
              autoComplete="off"
              id="inviteCode"
              required
            />
          </div>
        )}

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
            autoComplete="email"
            spellCheck="false"
            id="email"
            required
          />
        </div>

        {configuration["privilege.can-use-phone-number"] && (
          <div className="form-group phone-group">
            <label className="noselect" htmlFor="phone">
              Phone
            </label>
            <span className="form-control-multi">
              <select
                name="phoneCountryCode"
                id="phoneCountryCode"
                className="dropdown"
                defaultValue=""
                aria-label="Country Code"
              >
                <option disabled value="">
                  XX (+00)
                </option>
                {countryCodes.map((countryCode) => (
                  <option
                    key={`${countryCode.iso}-${countryCode.code}`}
                    value={countryCode.code}
                  >{`${countryCode.iso} (${countryCode.code})`}</option>
                ))}
              </select>
              <input
                type="tel"
                className="form-control"
                aria-label="Phone"
                placeholder={getPlaceholder("0000000000", configuration)}
                autoComplete="tel-national"
                spellCheck="false"
                id="phone"
              />
            </span>
          </div>
        )}

        <div className="form-group">
          <label htmlFor="password">{i18next.t("field.label.password")}</label>
          <PasswordInput
            id="password"
            ariaLabel="Password"
            placeholder={getPlaceholder(i18next.t("field.placeholder.password"), configuration)}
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

        {googleSsoEnabled && (
          <>
            <div className="form-divider">{i18next.t("divider.or", { defaultValue: "or" })}</div>
            <button type="button" disabled={submitting} onClick={handleSSOClick} className="button outline">
              <img src={`/images/google-icon-${theme === "light" ? "black" : "white"}.svg`} alt="" height="18" />
              <span>{i18next.t("button.signup.google")}</span>
            </button>
          </>
        )}
      </div>

      <div className="page-links">
        <a href={"/login" + window.location.search} className="page-link" aria-label="Login">
          {i18next.t("link.login")}
        </a>
      </div>

      {(termsAndConditions || privacyPolicy) && (
        <div className="fineprint">
          <span>{i18next.t("message.terms-and-conditions")}</span>
          <div className="policies-container">
            {termsAndConditions && (
              <a href={termsAndConditions} target="_blank" rel="noreferrer">
                {i18next.t("button.terms-of-use")}
              </a>
            )}
            {termsAndConditions && privacyPolicy ? <span>•</span> : null}
            {privacyPolicy && (
              <a href={privacyPolicy} target="_blank" rel="noreferrer">
                {i18next.t("button.privacy-policy")}
              </a>
            )}
          </div>
        </div>
      )}
    </form>
  );
}
