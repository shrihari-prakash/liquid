import { ConfigurationContext } from "../context/configuration.js";
import { ThemeContext } from "../context/theme.js";

export default function BrandHeader({ title, subtitle, inlineBrand = false, children }) {
  const configuration = React.useContext(ConfigurationContext);
  const theme = React.useContext(ThemeContext);
  const [iconLoaded, setIconLoaded] = React.useState(false);

  const appName = configuration["content.app-name"];
  const headerIcon = configuration[`assets.header-icon-${theme}`];

  const brandMark = headerIcon ? (
    <span className="app-icon-header">
      <img
        style={{ opacity: iconLoaded ? 1 : 0 }}
        onLoad={() => setIconLoaded(true)}
        onError={() => setIconLoaded(true)}
        alt={appName}
        src={headerIcon}
      />
    </span>
  ) : (
    <strong className="app-name">{appName}</strong>
  );

  return (
    <div className="brand-header noselect">
      {children}
      {!inlineBrand && headerIcon && <div className="brand-logo-wrap">{brandMark}</div>}
      <h1 className="brand-heading">
        {title}
        {inlineBrand && brandMark}
      </h1>
      {subtitle ? <p className="app-tagline">{subtitle}</p> : null}
    </div>
  );
}
