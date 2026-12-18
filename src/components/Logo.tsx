export function SupportSphereLogo({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="ss-brand-grad" x1="4" y1="4" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#3B82F6" />
          <stop offset="100%" stopColor="#7C3AED" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="32" height="32" rx="8" fill="url(#ss-brand-grad)" fillOpacity="0.16" stroke="url(#ss-brand-grad)" strokeWidth="1.5" />
      {/* Support shield / headset arc */}
      <path
        d="M11 19V16.5C11 12.634 14.134 9.5 18 9.5C21.866 9.5 25 12.634 25 16.5V19"
        stroke="#60A5FA"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <rect x="9" y="17.5" width="3.5" height="6" rx="1.5" fill="#3B82F6" />
      <rect x="23.5" y="17.5" width="3.5" height="6" rx="1.5" fill="#8B5CF6" />
      {/* AI intelligence core */}
      <circle cx="18" cy="18.5" r="2.75" fill="#A78BFA" />
      <path d="M18 13.5V15.75M18 21.25V23.5M14.5 18.5H15.25M20.75 18.5H21.5" stroke="#E0E7FF" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M23 24.5C21.8 26 20 26.8 18 26.8" stroke="#93C5FD" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
