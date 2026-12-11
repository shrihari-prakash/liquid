import { ConfigurationContext } from "../context/configuration.js";
import { prepareAuthorizationParams, useTitle } from "../utils/utils.js";
import { get } from "../utils/api.js";
import BrandHeader from "./brand-header.js";

export default function ConsentScreen() {
  const configuration = React.useContext(ConfigurationContext);

  const [clientInfo, setClientInfo] = React.useState(false);
  const [permissionsInfo, setPermissionsInfo] = React.useState(false);
  const [requiredScopes, setRequiredScopes] = React.useState([]);

  const submitButtonText = i18next.t("button.consent");
  const authParams = prepareAuthorizationParams(configuration);

  React.useEffect(() => {
    (async () => {
      const clientResult = await get(`/client/${authParams.client_id}`);
      const permissionsResult = await get("/user/scopes");
      setClientInfo(clientResult.data.data.client);
      setRequiredScopes(authParams.scope.split(",").filter(Boolean));
      setPermissionsInfo(permissionsResult.data.data.scopes);
      console.log(clientResult.data.data, permissionsResult.data.data);
    })();
  }, []);

  const onConsent = () => {
    const params = new URLSearchParams(authParams);
    window.location = `/oauth/authorize?${params.toString()}`;
  };

  const onDeny = () => {
    const redirectUri = new URL(authParams.redirect_uri);
    redirectUri.searchParams.append("error", "access_denied");
    redirectUri.searchParams.append("error_description", "Access was denied by the user");
    redirectUri.searchParams.append("state", authParams.state);
    window.location = redirectUri;
  };

  React.useEffect(() => useTitle(configuration["content.app-name"], i18next.t("title.consent")), []);

  return clientInfo && permissionsInfo ? (
    <div className="form form-wide">
      <BrandHeader
        title={i18next.t("heading.consent")}
        subtitle={i18next.t("message.consent", { app_name: clientInfo.displayName })}
      />

      <div className="consent-form noselect">
        <ul className="scope-container">
          {requiredScopes.map((scope) => (
            <li className="scope-item" key={scope}>
              <span className="scope-item-icon" aria-hidden="true">
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              </span>
              <div className="scope-item-desc">{permissionsInfo[scope]?.description || scope}</div>
            </li>
          ))}
        </ul>
        <p className="consent-notice">{i18next.t("message.consent-warning")}</p>
      </div>

      <div className="multi-action">
        <button type="button" onClick={onDeny} className="button outline">
          {i18next.t("button.refuse")}
        </button>
        <button type="button" disabled={!clientInfo || !permissionsInfo} onClick={onConsent} className="button">
          {submitButtonText}
        </button>
      </div>
    </div>
  ) : (
    <div className="form-loader">
      <div className="spinner"></div>
      <span>Loading Consent...</span>
    </div>
  );
}
