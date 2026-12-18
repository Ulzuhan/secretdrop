import type { SVGProps } from "react";

/**
 * Iconos dibujados aquí, sin dependencia: la CSP no deja cargar nada de fuera
 * y una biblioteca entera por veinte trazos no se justifica.
 */
const PATHS = {
  sun: "M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4M17.6 17.6 19 19M19 5l-1.4 1.4M6.4 17.6 5 19",
  moon: "M20.9 14.5A9.1 9.1 0 0 1 9.5 3.1a9.15 9.15 0 1 0 11.4 11.4Z",
  badge:"M4 5.5h16A2 2 0 0 1 22 7.5v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-10a2 2 0 0 1 2-2ZM14 10h5m-5 4h3M6 10.7a2 2 0 1 0 4 0 2 2 0 1 0-4 0Zm-.9 5.4c.9-2.4 4.9-2.4 5.8 0",
  expand:"M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5",
  shrink:"M9 4v5H4m16 0h-5V4m0 16v-5h5m-16 0h5v5",
  share:"M12 15V2m-4 4 4-4 4 4M7 9H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V10a1 1 0 0 0-1-1h-2",
  wrap:"M4 6h16M4 11h13a3.5 3.5 0 0 1 0 7h-5m3 3-3-3 3-3M4 17h3",
  timer:"M9 2h6m-3 0v3m6 2 2-2M4 14a8 8 0 1 1 16 0 8 8 0 1 1-16 0Zm8 0 3-4",
  search: "M18 10.6a7.4 7.4 0 1 1-14.8 0 7.4 7.4 0 0 1 14.8 0ZM16 16l5 5",
  calendar: "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm3-3v6m8-6v6M3 11h18",
  edit: "M4 16 15.8 4.2a2.9 2.9 0 0 1 4 4L8 20l-5 1 1-5Zm10-10 4 4M12 20h9",
  unlink: "m8.5 10.5-3.1 3.1a4.1 4.1 0 0 0 5.8 5.8l3-3M15.5 13.5l3.1-3.1a4.1 4.1 0 0 0-5.8-5.8l-3 3M3 3l18 18",
  block: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM5.64 5.64l12.72 12.72",
  checkCircle: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM8 12l2.7 2.7L16 9.4",
  terminal: "M4 5.5h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1ZM7 9l3 3-3 3m6 0h4",
  wifi: "M2 8.4a15.2 15.2 0 0 1 20 0m-17 3.8a10.5 10.5 0 0 1 14 0m-11 3.5a6.2 6.2 0 0 1 8 0m-4 3.2v.4",
  database: "M20 5.5c0 1.8-3.6 3.2-8 3.2S4 7.3 4 5.5s3.6-3.2 8-3.2 8 1.4 8 3.2Zm0 0v13c0 1.8-3.6 3.2-8 3.2s-8-1.4-8-3.2v-13M4 12c0 1.8 3.6 3.2 8 3.2s8-1.4 8-3.2",
  code: "m7 7-5 5 5 5M17 7l5 5-5 5M14 4l-4 16",
  window: "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM3 9h18M7 6.5h.5M10 6.5h.5",
  globe: "M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 0 1 19 0ZM2.5 12h19M12 2.5c-5.4 5.5-5.4 13.5 0 19 5.4-5.5 5.4-13.5 0-19Z",
  document: "M6 2.5h8l5 5V20a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 20V4a1.5 1.5 0 0 1 1-1.5ZM13.5 3v5h5M8.5 12H15m-6.5 4h5",
  sort: "M8 20V4L4 8m4-4 4 4m4-4v16l-4-4m4 4 4-4",
  info: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 11v5m0-9v.4",
  sliders: "M3 6h8m4 0h6M3 12h2m4 0h12M3 18h11m4 0h3M13 4v4M7 10v4M16 16v4",
  plus: "M4 12h16M12 4v16",
  lock: "M7 11V8a5 5 0 0 1 10 0v3M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1Zm6 4v2",
  unlock: "M7 11V8a5 5 0 0 1 9.6-2M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1Zm6 4v2",
  flame: "M12 3c.6 3.2 2.3 4.7 4 6.6a6 6 0 1 1-9.4 6.9C7.4 14.6 9 13 9 11c1.6.9 2.2 2.2 2 3.7C13 13 13.3 9.5 12 3Z",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v5l3 2",
  eye: "M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Zm9.5 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  key: "M15 8a6 6 0 1 1-4.7 9.7L9 19H7v2H4v-3l6.3-6.3A6 6 0 0 1 15 8Zm1 3h.01",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7L12.5 17",
  copy: "M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1Zm-4 6H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1",
  check: "m5 12.5 4.5 4.5L19 7.5",
  refresh: "M20 12a8 8 0 0 1-14.2 5M4 12a8 8 0 0 1 14.2-5M18 3v4h-4M6 21v-4h4",
  logout: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4m7 14 5-5-5-5m5 5H9",
  external: "M15 3h6v6m0-6L10 14M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6",
  arrow: "M5 12h14m-6-6 6 6-6 6",
  shield: "M12 3 4 6v6c0 5 3.4 8.4 8 9 4.6-.6 8-4 8-9V6l-8-3Zm-3 9 2 2 4-4",
  alert: "M12 9v4m0 4h.01M10.3 4.3 2.6 18a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 4.3a2 2 0 0 0-3.4 0Z",
  chevron: "m6 9 6 6 6-6",
  sparkle: "M12 3v4m0 10v4m9-9h-4M7 12H3m14.5-6.5-2.8 2.8M9.3 14.7l-2.8 2.8m0-11 2.8 2.8m5.4 5.4 2.8 2.8",
  eyeOff: "m3 3 18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M7.3 7.3C4.5 9 2.5 12 2.5 12s3.5 6.5 9.5 6.5c1.8 0 3.3-.5 4.7-1.3M12 5.5c6 0 9.5 6.5 9.5 6.5s-.9 1.7-2.6 3.3",
  hourglass: "M6 3h12M6 21h12M7 3v3.5a5 5 0 0 0 2.3 4.2L12 12l-2.7 1.3A5 5 0 0 0 7 17.5V21m10-18v3.5a5 5 0 0 1-2.3 4.2L12 12l2.7 1.3a5 5 0 0 1 2.3 4.2V21",
  ghost: "M5 21v-9a7 7 0 0 1 14 0v9l-2.3-2-2.3 2-2.4-2-2.4 2-2.3-2L5 21Zm4.5-9h.01M14.5 12h.01",
  home: "M4 11 12 4l8 7v9a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1v-9Z",
  x: "M6 6l12 12M18 6 6 18",
  inbox: "M4 13h4l2 3h4l2-3h4M4 13V6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v7M4 13v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({
  name,
  size = 18,
  strokeWidth = 1.8,
  ...rest
}: { name: IconName; size?: number; strokeWidth?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
