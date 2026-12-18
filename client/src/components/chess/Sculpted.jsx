import { useId } from "react";

const names = {
  K: "king",
  Q: "queen",
  R: "rook",
  B: "bishop",
  N: "knight",
  P: "pawn",
};

// All pieces share the same foot, rim light and left-hand light source.
function Foot({ pawn }) {
  return (
    <g transform={pawn ? "translate(9 0) scale(.82 1)" : undefined}>
      <path d="M26 72 Q19 72 16 81 Q13 88 21 88 H79 Q87 88 84 81 Q81 72 74 72Z" />
      <path
        d="M18 83 H82 Q84 87 78 87 H22 Q17 87 18 83"
        fill="#0b1019"
        fillOpacity=".23"
        stroke="none"
      />
      <path
        d="M23 79 Q25 76 30 76 H50"
        fill="none"
        stroke="white"
        strokeOpacity=".45"
        strokeWidth="2.5"
      />
    </g>
  );
}
function Shape({ kind, ink, detail }) {
  const light = {
    fill: "none",
    stroke: "white",
    strokeOpacity: ink === "#191a1d" ? 0.32 : 0.82,
    strokeWidth: 3.1,
  };
  switch (kind) {
    case "P":
      return (
        <>
          <path d="M31 75 Q40 65 41 50 C24 40 31 17 50 17 C69 17 76 40 59 50 Q60 65 69 75Z" />
          <path d="M39 32 Q41 24 49 24 M43 65 L45 57" {...light} />
          <path
            d="M40 49 Q50 52 60 49"
            stroke={detail}
            fill="none"
            strokeWidth="3.5"
          />
        </>
      );
    case "R":
      return (
        <>
          <path d="M27 74 L32 37 L21 31 V13 H34 V23 H43 V13 H57 V23 H66 V13 H79 V31 L68 37 L73 74Z" />
          <path d="M32 38 H68 M30 66 H70" stroke={detail} strokeWidth="3.6" />
          <path d="M38 44 L36 60 M27 18 V28 L35 32" {...light} />
          <path d="M31 72 H69" stroke={ink} strokeWidth="7" />
          <path d="M31 72 H69" stroke={detail} strokeWidth="2.5" />
        </>
      );
    case "N":
      return (
        <>
          <path d="M25 74 C25 63 46 56 49 43 Q43 48 35 48 L25 56 Q21 59 17 54 L12 47 Q11 44 15 40 L30 23 L30 12 Q30 9 33 10 L43 16 Q69 12 79 39 Q85 55 76 74Z" />
          <path
            d="M49 43 Q54 39 54 33 Q61 46 47 58 Q39 65 38 73 H26 Q25 65 39 56 Q47 51 49 43"
            stroke="none"
            fill="#121722"
            opacity=".24"
          />
          <path d="M49 43 Q54 39 54 33" fill="none" stroke={detail} />
          <path
            d="M50 23 Q76 30 71 62 Q68 40 50 23"
            fill={detail}
            stroke="none"
          />
          <path
            d="M29 34 L39 28 Q39 36 29 34"
            fill={detail}
            stroke={detail}
            strokeWidth="1.5"
          />
          <path d="M19 46 L21 44" stroke={detail} strokeWidth="3.8" />
          <path d="M36 22 L35 17 M43 60 Q54 52 56 46" {...light} />
        </>
      );
    case "B":
      return (
        <>
          <path d="M25 74 Q37 63 38 55 C21 42 30 28 44 17 A7.6 7.6 0 1 1 56 17 C70 28 79 42 62 55 Q63 63 75 74Z" />
          <path
            d="M49 41 L61 26"
            fill="none"
            stroke={detail}
            strokeWidth="5.4"
          />
          <path d="M37 41 Q36 34 46 26" {...light} />
          <path d="M35 55 Q50 58 65 55 L64 61 Q50 65 36 61Z" />
          <path d="M40 58 H56" {...light} strokeWidth="2" />
        </>
      );
    case "Q":
      return (
        <>
          <path d="M23 74 Q32 67 31 55 L14 30 L35 43 L31 20 L45 40 L50 13 L55 40 L69 20 L65 43 L86 30 L69 55 Q68 67 77 74Z" />
          {[
            [14, 29],
            [30, 19],
            [50, 12],
            [70, 19],
            [86, 29],
          ].map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r="5.5" />
          ))}
          <path
            d="M30 55 Q50 48 70 55 M31 62 Q50 57 69 62"
            stroke={detail}
            strokeWidth="3.2"
            fill="none"
          />
          <path d="M37 67 Q43 65 52 65" {...light} />
        </>
      );
    case "K":
      return (
        <>
          <path d="M46 30 V20 H37 V13 H46 V6 H54 V13 H63 V20 H54 V30Z" />
          <path d="M25 74 Q31 67 30 56 C27 51 11 43 16 31 C21 20 38 23 50 37 C62 23 79 20 84 31 C89 43 73 51 70 56 Q69 67 75 74Z" />
          <path
            d="M50 36 V49 M30 56 Q50 49 70 56 M31 63 Q50 57 69 63"
            fill="none"
            stroke={detail}
            strokeWidth="3.6"
          />
          <path d="M24 39 Q21 30 31 31 M57 40 Q62 33 69 31" {...light} />
        </>
      );
  }
}

export function Sculpted({ code }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const white = code[0] === "w";
  const ink = white ? "#303234" : "#191a1d",
    detail = white ? "#383b40" : "#ecedeb";
  const palette = white
    ? ["#f0ede5", "#fffef9", "#fffef9", "#d2d0c9", "#b5b5b1"]
    : ["#41434a", "#53555b", "#393b40", "#26282c", "#35373b"];
  return (
    <svg
      viewBox="0 0 100 100"
      width="100%"
      height="100%"
      className="sculpted"
      aria-label={(white ? "White " : "Black ") + names[code[1]]}
      role="img"
    >
      <defs>
        <linearGradient id={uid} x1="0%" y1="45%" x2="100%" y2="55%">
          {palette.map((color, i) => (
            <stop
              key={i}
              offset={["0%", "23%", "55%", "84%", "100%"][i]}
              stopColor={color}
            />
          ))}
        </linearGradient>
      </defs>
      <ellipse
        cx="51"
        cy="89"
        rx={code[1] === "P" ? 29 : 35}
        ry="4"
        fill="#101820"
        opacity=".21"
      />
      <g
        fill={"url(#" + uid + ")"}
        stroke={ink}
        strokeWidth="3.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <Shape kind={code[1]} ink={ink} detail={detail} />
        <Foot pawn={code[1] === "P"} />
      </g>
    </svg>
  );
}
export const sculptedPieces = Object.fromEntries(
  ["w", "b"].flatMap((side) =>
    Object.keys(names).map((kind) => {
      const code = side + kind;
      return [code, () => <Sculpted code={code} />];
    }),
  ),
);
