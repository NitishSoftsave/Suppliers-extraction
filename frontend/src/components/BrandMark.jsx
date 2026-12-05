import { useId } from "react";

/**
 * SupplierFinder logo mark: a factory (manufacturer) seen through a magnifier (finder) with a gold check (verified),
 * gold smoke and a gold orbit swoosh. Redrawn as a vector from the brand artwork (public/logo-full.png).
 * The factory, lens and handle use currentColor (--logo-ink: navy on light, off-white on dark); the gold keeps its gradients.
 * public/favicon.svg reuses this geometry minus the swoosh, so keep the two in step.
 */
export default function BrandMark({ height = 52 }) {
  const uid = useId();
  const id = (n) => `${uid}${n}`;
  const url = (n) => `url(#${id(n)})`;
  return (
    <svg height={height} viewBox="50 85 570 425" aria-hidden="true" focusable="false" style={{ width: "auto", display: "block" }}>
      <defs>
        <linearGradient id={id("low")} gradientUnits="userSpaceOnUse" x1="60" y1="0" x2="345" y2="0"><stop offset="0" stopColor="#b87208" /><stop offset="1" stopColor="#f0bc45" /></linearGradient>
        <linearGradient id={id("up")} gradientUnits="userSpaceOnUse" x1="590" y1="214" x2="535" y2="345"><stop offset="0" stopColor="#bb780a" /><stop offset="1" stopColor="#f2c352" /></linearGradient>
        <linearGradient id={id("smoke")} gradientUnits="userSpaceOnUse" x1="395" y1="150" x2="534" y2="120"><stop offset="0" stopColor="#e9b43c" /><stop offset="0.45" stopColor="#f6c64b" /><stop offset="1" stopColor="#cf9423" /></linearGradient>
        <linearGradient id={id("check")} gradientUnits="userSpaceOnUse" x1="405" y1="430" x2="500" y2="361"><stop offset="0" stopColor="#c4850e" /><stop offset="1" stopColor="#e0a82c" /></linearGradient>
        {/* clear halo around the lens, plus the three factory windows */}
        <mask id={id("cut")} maskUnits="userSpaceOnUse" x="50" y="85" width="570" height="425">
          <rect x="50" y="85" width="570" height="425" fill="#fff" />
          <circle cx="448" cy="392" r="105" fill="#000" />
          <rect x="161.5" y="340" width="30" height="31.5" fill="#000" />
          <rect x="208" y="340" width="30" height="31.5" fill="#000" />
          <rect x="255" y="340" width="29.5" height="31.5" fill="#000" />
        </mask>
      </defs>
      <g mask={`url(#${id("cut")})`}>
        <path d="M502.5 211.5C520 207 560 205 585 214C605 222 614 240 612.5 252C605 295 570 330 540 350L522.5 326C555 300 580 275 582 252C583 232 565 219 532.5 213C520 212 510 212 502.5 211.5Z" fill={url("up")} />
        <path d="M108.5 378.5C78 398 56 425 62 445C70 468 105 474 140 471C200 466 270 440 345 420L343.5 394C280 412 210 435 150 450C115 458 85 452 80 435C76 418 90 396 108.5 378.5Z" fill={url("low")} />
        <path d="M112.5 491C190 468 290 438 346 425L356 445C300 468 250 490 215 490C185 495 155 497 140 496C130 494 118 493 112.5 491Z" fill="currentColor" />
        <path d="M115 315L234 243.5V299L321.5 243.5V299L381 264V400L350 386C270 410 190 430 115 439Z" fill="currentColor" />
        <path d="M392.5 212.5H451.5L456.5 330H386Z" fill="currentColor" />
      </g>
      <path d="M392.5 202.5V192Q392.5 183 401 183H445Q451 183 451 190V202.5Z" fill="currentColor" />
      <path d="M393.5 189C396 160 420 138 455 130C490 124 515 118 534 94C532 125 520 150 500 163C480 175 455 172 435 165C418 160 405 168 393.5 189Z" fill={url("smoke")} />
      <circle cx="448" cy="392" r="82" fill="none" stroke="currentColor" strokeWidth="22" />
      <path d="M525 450L562 498" fill="none" stroke="currentColor" strokeWidth="30" strokeLinecap="round" />
      <path d="M405 391L438.5 426.5L497.5 361.5" fill="none" stroke={url("check")} strokeWidth="27" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
