import type { ReactNode, SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Svg({ size = 16, children, ...props }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export function IconCommand(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="4" y="4" width="6" height="6" rx="1" />
      <rect x="14" y="4" width="6" height="6" rx="1" />
      <rect x="4" y="14" width="6" height="6" rx="1" />
      <rect x="14" y="14" width="6" height="6" rx="1" />
    </Svg>
  );
}

export function IconWatch(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <path d="M10 10.5v3l3-1.5-3-1.5z" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function IconVideo(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3" y="6" width="12" height="12" rx="2" />
      <path d="M15 10l6-3v10l-6-3z" />
    </Svg>
  );
}

export function IconMusic(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M9 18V6l10-2v12" />
      <circle cx="7" cy="18" r="2.2" />
      <circle cx="17" cy="16" r="2.2" />
    </Svg>
  );
}

export function IconImage(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="4" y="5" width="16" height="14" rx="2" />
      <circle cx="9" cy="10" r="1.4" />
      <path d="M4 16l4.5-4 3.2 3.2L15 12l5 5" />
    </Svg>
  );
}

export function IconCube(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" />
      <path d="M12 12l8-4.5M12 12v9M12 12L4 7.5" />
    </Svg>
  );
}

export function IconSpark(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 3l1.4 5.2L18 9.5l-4.6 1.6L12 16l-1.4-4.9L6 9.5l4.6-1.3L12 3z" />
      <path d="M18 14l.6 2 2 .6-2 .6-.6 2-.6-2-2-.6 2-.6.6-2z" />
    </Svg>
  );
}

export function IconMark(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v4l2.5 1.5" />
    </Svg>
  );
}

export function IconGitHub(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M9 19c-4 1.2-4-2-6-2m12 4v-3.2a2.8 2.8 0 0 0-.8-2.2c2.6-.3 5.3-1.3 5.3-5.8a4.4 4.4 0 0 0-1.2-3.1 4.1 4.1 0 0 0-.1-3s-1-.3-3.2 1.2a11 11 0 0 0-5.8 0C6.8 2.7 5.8 3 5.8 3a4.1 4.1 0 0 0-.1 3 4.4 4.4 0 0 0-1.2 3.1c0 4.5 2.7 5.5 5.3 5.8a2.8 2.8 0 0 0-.8 2.2V21" />
    </Svg>
  );
}

export function IconPlus(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 5v14M5 12h14" />
    </Svg>
  );
}

export function IconFilter(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 6h16l-6 7v5l-4-2v-3L4 6z" />
    </Svg>
  );
}

export function IconMore(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="6" cy="12" r="1" fill="currentColor" />
      <circle cx="12" cy="12" r="1" fill="currentColor" />
      <circle cx="18" cy="12" r="1" fill="currentColor" />
    </Svg>
  );
}

export function IconHelp(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9a2.5 2.5 0 1 1 3.2 2.4c-.8.3-1.2.8-1.2 1.6V14" />
      <path d="M12 17h.01" />
    </Svg>
  );
}

export function IconPrev(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M15 6l-6 6 6 6" />
    </Svg>
  );
}

export function IconNext(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M9 6l6 6-6 6" />
    </Svg>
  );
}

export function IconPlay(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 5.5v13l11-6.5-11-6.5z" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function IconPause(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 6h3v12H8zM13 6h3v12h-3z" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function IconVolume(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 10h3l5-4v12l-5-4H4z" />
      <path d="M16 9.5a3.5 3.5 0 0 1 0 5" />
    </Svg>
  );
}

export function IconSettings(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3.5v2.2M12 18.3V20.5M4.8 6.8l1.6 1.6M17.6 15.6l1.6 1.6M3.5 12h2.2M18.3 12H20.5M4.8 17.2l1.6-1.6M17.6 8.4l1.6-1.6" />
    </Svg>
  );
}

export function IconFullscreen(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 4H4v4M16 4h4v4M8 20H4v-4M20 16v4h-4" />
    </Svg>
  );
}

export function IconThumbUp(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 11v9H5a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3z" fill="currentColor" stroke="none" />
      <path d="M8 11l3.2-6.2A2 2 0 0 1 14.8 6.2V9H19a2 2 0 0 1 2 2.3l-1 6.2A2 2 0 0 1 18 19.5H8" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function IconThumbDown(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 13V4H5a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h3z" fill="currentColor" stroke="none" />
      <path d="M8 13l3.2 6.2a2 2 0 0 0 3.6-1.4V15H19a2 2 0 0 0 2-2.3l-1-6.2A2 2 0 0 0 18 4.5H8" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function IconGuide(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="8" r="3" />
      <path d="M6 19c1.2-3 3.2-4.5 6-4.5S16.8 16 18 19" />
    </Svg>
  );
}

export function IconTakeover(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 11V7.5a1.5 1.5 0 0 1 3 0V11" />
      <path d="M11 10.5V6.5a1.5 1.5 0 0 1 3 0V11" />
      <path d="M14 11V8a1.5 1.5 0 0 1 3 0v6.5c0 3-2 5.5-5.2 5.5H11c-2.4 0-4-1.2-5-3L4.2 14" />
    </Svg>
  );
}

export function IconBackground(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="7" y="7" width="12" height="12" rx="2" />
      <path d="M5 16V5h11" />
    </Svg>
  );
}

export function IconSend(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 12l16-7-6 16-2.5-6.5L4 12z" />
    </Svg>
  );
}

export function IconCollapse(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M9 6l6 6-6 6" />
    </Svg>
  );
}

export function IconMinus(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M6 12h12" />
    </Svg>
  );
}

export function IconSquare(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="6" y="6" width="12" height="12" rx="1.5" />
    </Svg>
  );
}

export function IconClose(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M7 7l10 10M17 7L7 17" />
    </Svg>
  );
}

export function IconPanels(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3" y="4" width="7" height="16" rx="1.5" />
      <rect x="14" y="4" width="7" height="16" rx="1.5" />
    </Svg>
  );
}

export function IconChat(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M5 6.5h14a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H9l-4 3v-3H5a1.5 1.5 0 0 1-1.5-1.5V8A1.5 1.5 0 0 1 5 6.5z" />
    </Svg>
  );
}

export function IconLogo({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M16.2 8.1c-.4-1.6-1.9-2.7-3.9-2.7-2.5 0-4.2 1.4-4.2 3.3 0 3.5 8.4 1.8 8.4 5.6 0 1.9-1.9 3.3-4.4 3.3-2.1 0-3.8-1-4.5-2.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}
