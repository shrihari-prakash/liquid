import BrandHeader from "./brand-header.js";

export default function NotFound() {
  const allowedKeys = ["message.page-not-found", "error.account-does-not-exist"];
  let messageKey = allowedKeys[0];
  const params = new URLSearchParams(window.location.search);
  if (params.has("message")) {
    messageKey = params.get("message");
  }
  if (!allowedKeys.includes(messageKey)) {
    messageKey = allowedKeys[0];
  }
  const message = i18next.t(messageKey);

  return (
    <div className="form not-found-card">
      <BrandHeader title={message}>
        <span className="not-found-code">404</span>
      </BrandHeader>
      <div className="form-actions">
        <a href={"/login" + window.location.search} className="button outline">
          {i18next.t("link.login-minimal")}
        </a>
      </div>
    </div>
  );
}
