export default function PasskeyIcon({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="8.5" cy="7.5" r="3.5" />
      <path d="M2 19.5C2 16.19 4.91 13.5 8.5 13.5S15 16.19 15 19.5V20H2v-.5Z" />
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M18.5 7.5a3 3 0 0 0-1 5.83V20.5h2v-1.2h2v-1.5h-2v-1.1h2v-1.5h-2v-1.87a3 3 0 0 0-1-5.83Zm0 4.1a1.1 1.1 0 1 0 0-2.2 1.1 1.1 0 0 0 0 2.2Z"
      />
    </svg>
  );
}
