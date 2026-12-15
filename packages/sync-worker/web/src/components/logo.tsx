/** The Glossa mark: three manuscript lines and a margin-note rule. */
export function LogoMark({ size = 22 }: { size?: number }) {
  return (
    <svg
      className="logo-mark"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      strokeLinecap="round"
      strokeWidth={2.25}
      aria-hidden="true"
    >
      <path d="M4 6.5h9M4 12h6.5M4 17.5h8" />
      <path d="M18.5 5.5v13" />
    </svg>
  );
}
