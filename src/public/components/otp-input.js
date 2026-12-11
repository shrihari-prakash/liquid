export default function OtpInput({ length = 6, id = "code", autoFocus = true }) {
  const [value, setValue] = React.useState("");
  const [isFocused, setIsFocused] = React.useState(false);
  const inputRef = React.useRef(null);

  React.useEffect(() => {
    if (autoFocus && inputRef.current) {
      inputRef.current.focus();
    }
  }, [autoFocus]);

  const handleChange = (e) => {
    const digitsOnly = e.target.value.replace(/\D/g, "").slice(0, length);
    setValue(digitsOnly);
  };

  const handleClick = () => {
    if (inputRef.current) {
      inputRef.current.focus();
    }
  };

  return (
    <div className="otp-wrapper" onClick={handleClick}>
      <div className="otp-container" aria-hidden="true">
        {Array.from({ length }).map((_, index) => {
          const char = value[index] || "";
          const isActive =
            isFocused &&
            (value.length === index || (value.length === length && index === length - 1));

          return (
            <div
              key={index}
              className={
                "otp-slot" +
                (isActive ? " otp-slot-active" : "") +
                (char ? " otp-slot-filled" : "")
              }
            >
              {char}
              {isActive && !char && <span className="otp-caret" />}
            </div>
          );
        })}
      </div>
      <input
        ref={inputRef}
        id={id}
        name={id}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        maxLength={length}
        value={value}
        onChange={handleChange}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        className="otp-real-input"
        aria-label="Verification Code"
        required
      />
    </div>
  );
}
