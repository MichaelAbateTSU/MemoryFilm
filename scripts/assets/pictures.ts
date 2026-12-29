/** Draws the twelve placeholder pictures for the fictional Rosa film. They depict nobody. */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

type Look = { hair: string; skin: string; top: string; style?: 'bun' | 'long' | 'short' | 'curly'; grey?: boolean };
const ROSA: Look = { hair: '#4a3029', skin: '#c98e68', top: '#b8492f', style: 'bun', grey: true };
const DANI: Look = { hair: '#2b1d1a', skin: '#bd8160', top: '#2f5d62', style: 'long' };

function person(x: number, y: number, s: number, look: Look, extra = ''): string {
  const { hair, skin, top, style } = look;
  const back = style === 'long' ? `<path d="M-92 -40 Q-104 -150 0 -156 Q104 -150 92 -40 L100 120 Q60 140 0 130 Q-60 140 -100 120Z" fill="${hair}"/>`
    : style === 'curly' ? `<g fill="${hair}">${[[-80, -80], [-60, -130], [0, -155], [60, -130], [80, -80], [-92, -30], [92, -30]].map(([a, b]) => `<circle cx="${a}" cy="${b}" r="48"/>`).join('')}</g>`
    : style === 'bun' ? `<circle cx="34" cy="-168" r="42" fill="${hair}"/>` : '';
  const fringe = style === 'short' ? `<path d="M-84 -40 Q-96 -140 0 -142 Q96 -140 84 -40 Q70 -96 10 -98 Q-60 -98 -84 -40Z" fill="${hair}"/>`
    : `<path d="M-86 -14 Q-104 -146 0 -148 Q104 -146 86 -14 Q82 -84 20 -102 Q-40 -96 -66 -66 Q-82 -46 -86 -14Z" fill="${hair}"/>`;
  const streak = look.grey ? `<path d="M-30 -140 Q-70 -110 -78 -50" stroke="#a89488" stroke-width="9" fill="none" stroke-linecap="round" opacity=".8"/>` : '';
  return `<g transform="translate(${x} ${y}) scale(${s})">${back}
    <path d="M-190 420 Q-196 170 -70 142 L70 142 Q196 170 190 420Z" fill="${top}"/>
    <path d="M-36 80 L36 80 L44 150 Q0 190 -44 150Z" fill="${skin}"/><path d="M-36 96 Q0 128 36 96 L38 118 Q0 148 -38 118Z" fill="#000" opacity=".12"/>
    <ellipse cx="0" cy="-10" rx="82" ry="102" fill="${skin}"/>
    <ellipse cx="-44" cy="24" rx="19" ry="12" fill="#c9553f" opacity=".28"/><ellipse cx="44" cy="24" rx="19" ry="12" fill="#c9553f" opacity=".28"/>
    <path d="M-48 -10 Q-34 -24 -20 -10M20 -10 Q34 -24 48 -10" stroke="#3a231c" stroke-width="7" fill="none" stroke-linecap="round"/>
    <path d="M-30 40 Q0 72 30 40" stroke="#7a2f24" stroke-width="7" fill="none" stroke-linecap="round"/><path d="M0 -4 Q9 14 -3 18" stroke="#000" opacity=".22" stroke-width="5" fill="none" stroke-linecap="round"/>
    ${fringe}${streak}${extra}</g>`;
}

const plate = (x: number, y: number, r: number, rim = '#8aa5a0') =>
  `<g transform="translate(${x} ${y})"><ellipse cy="${r * 0.1}" rx="${r * 1.04}" ry="${r * 0.44}" fill="#000" opacity=".18"/><ellipse rx="${r}" ry="${r * 0.42}" fill="#fbf5e9"/><ellipse rx="${r * 0.86}" ry="${r * 0.35}" fill="none" stroke="${rim}" stroke-width="${r * 0.035}"/><ellipse rx="${r * 0.62}" ry="${r * 0.25}" fill="#f1e8d8"/></g>
  <g fill="#9a8f84"><rect x="${x - r * 1.35}" y="${y - r * 0.3}" width="${r * 0.05}" height="${r * 0.62}" rx="3"/><rect x="${x + r * 1.26}" y="${y - r * 0.3}" width="${r * 0.06}" height="${r * 0.62}" rx="3"/></g>`;
const mug = (x: number, y: number, s: number, c: string) =>
  `<g transform="translate(${x} ${y}) scale(${s})"><path d="M44 -52 q42 0 38 34 q-4 32 -44 30" fill="none" stroke="${c}" stroke-width="13"/><path d="M-50 -70 L50 -70 L42 44 Q0 58 -42 44Z" fill="${c}"/><ellipse cy="-70" rx="50" ry="14" fill="#3c2417"/></g>`;
const plant = (x: number, y: number, s: number) =>
  `<g transform="translate(${x} ${y}) scale(${s})"><g fill="#5f7a4d">${[-60, -30, 0, 30, 60].map((a) => `<path d="M0 0 Q-30 -90 0 -170 Q30 -90 0 0Z" transform="rotate(${a})"/>`).join('')}</g><path d="M-56 -6 L56 -6 L42 92 L-42 92Z" fill="#b8633f"/></g>`;
const cake = (x: number, y: number, s: number, lit = true) =>
  `<g transform="translate(${x} ${y}) scale(${s})"><ellipse cy="96" rx="220" ry="40" fill="#e9dfcf"/><path d="M-170 -40 L170 -40 L170 80 Q0 124 -170 80Z" fill="#f3d9b6"/><path d="M-170 -40 L170 -40 L170 0 Q140 40 110 4 Q80 44 50 8 Q20 48 -14 8 Q-46 44 -76 6 Q-106 40 -136 4 Q-156 26 -170 0Z" fill="#fff6ea"/><ellipse cy="-40" rx="170" ry="38" fill="#fffaf1"/>${[-100, -50, 0, 50, 100].map((a, i) => `<rect x="${a - 5}" y="-116" width="10" height="76" fill="${['#b8492f', '#2f5d62', '#d9a441'][i % 3]}"/>${lit ? `<circle cx="${a}" cy="-134" r="34" fill="#ffd27a" opacity=".32"/><path d="M${a} -152 q14 20 0 34 q-14 -14 0 -34" fill="#ffb63d"/>` : ''}`).join('')}</g>`;
const windowPane = (x: number, y: number, w: number, h: number, sky: string, inside = '') =>
  `<g transform="translate(${x} ${y})"><rect x="-22" y="-22" width="${w + 44}" height="${h + 44}" fill="#f4ead8"/><svg width="${w}" height="${h}">${`<rect width="100%" height="100%" fill="${sky}"/>`}${inside}</svg><path d="M${w / 2} 0V${h}M0 ${h / 2}H${w}" stroke="#f4ead8" stroke-width="14"/></g>`;

const W = 1600;
const H = 1200;
const land = (body: string) => ({ w: W, h: H, body });
const port = (body: string) => ({ w: H, h: W, body });
const wall = (c: string, w: number, h: number) => `<rect width="${w}" height="${h}" fill="${c}"/>`;
const table = (y: number, w: number, h: number, c = '#9c6238') =>
  `<rect y="${y}" width="${w}" height="${h}" fill="${c}"/><rect y="${y}" width="${w}" height="16" fill="#fff" opacity=".12"/>`;

const PICTURES: Record<string, { w: number; h: number; body: string }> = {
  '01-rosa-in-the-garden': port(`${wall('#dfe3bf', H, W)}<circle cx="930" cy="280" r="190" fill="#f8e7a8" opacity=".8"/><path d="M0 760 Q300 600 640 720 T1200 660 V1600 H0Z" fill="#9db07a"/><path d="M0 980 Q360 850 760 960 T1200 920 V1600 H0Z" fill="#74905a"/>${plant(170, 1180, 1.7)}${plant(1050, 1140, 1.5)}${person(600, 820, 1.75, ROSA)}${[[120, 700], [220, 640], [1060, 720], [980, 650], [330, 730]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="26" fill="#d9674a"/><circle cx="${x}" cy="${y}" r="9" fill="#f8d477"/>`).join('')}`),
  '02-the-extra-plate': land(`${wall('#e8c999', W, H)}${windowPane(560, 90, 480, 360, '#f7dca6', '<circle cx="330" cy="150" r="70" fill="#fff3cf"/>')}${table(560, W, 640)}${plate(340, 720, 150)}${plate(800, 690, 140)}${plate(1260, 720, 150)}${plate(800, 990, 190, '#b8492f')}${mug(1090, 850, 0.9, '#2f5d62')}${mug(520, 850, 0.9, '#b8492f')}`),
  '03-kitchen-window': port(`${wall('#c9d3bd', H, W)}${windowPane(250, 170, 700, 640, '#fbe3b0', '<path d="M0 470 Q200 380 420 450 T700 420 V640 H0Z" fill="#8fa66e"/><circle cx="520" cy="190" r="80" fill="#fff6da"/>')}${table(1010, H, 590, '#efe3cd')}${plant(330, 910, 0.95)}${plant(870, 910, 0.8)}<path d="M430 1050 h340 l-24 220 q-146 44 -292 0Z" fill="#b8492f"/><ellipse cx="600" cy="1050" rx="178" ry="34" fill="#8a3220"/><path d="M520 960 q-30 -50 0 -100 t0 -100M620 950 q-30 -50 0 -100 t0 -100M700 960 q-30 -50 0 -100" stroke="#fff" stroke-width="14" opacity=".45" fill="none" stroke-linecap="round"/>`),
  '04-road-at-night': land(`${wall('#1f2a44', W, H)}${[[200, 140], [420, 90], [700, 190], [1010, 110], [1330, 160], [1480, 300], [90, 330]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5" fill="#f6ecd2"/>`).join('')}<circle cx="1240" cy="260" r="80" fill="#f3e6c0"/><path d="M0 640 Q400 520 800 620 T1600 580 V1200 H0Z" fill="#17203a"/><path d="M700 620 L900 620 L1500 1200 H100Z" fill="#2c3550"/><path d="M797 640h8l10 90h-26zM784 800h32l14 120h-60zM764 990h72l24 210h-120z" fill="#e8c77a"/><path d="M470 860 L60 1200 H760Z" fill="#ffe6a0" opacity=".2"/><g transform="translate(560 760)"><path d="M-150 40 Q-146 -10 -96 -14 L-60 -84 Q0 -98 60 -84 L96 -14 Q146 -10 150 40 V110 H-150Z" fill="#8c3b2a"/><path d="M-76 -18 L-48 -70 Q0 -80 48 -70 L76 -18Z" fill="#f2d79b"/><circle cx="-108" cy="36" r="24" fill="#fff1bd"/><circle cx="108" cy="36" r="24" fill="#fff1bd"/><rect x="-136" y="104" width="54" height="40" rx="10" fill="#111"/><rect x="82" y="104" width="54" height="40" rx="10" fill="#111"/></g>`),
  '05-thermos-of-coffee': port(`${wall('#33405a', H, W)}<path d="M0 0 H1200 V620 Q600 500 0 620Z" fill="#1b2540"/>${[[160, 160], [480, 100], [820, 210], [1040, 120]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5" fill="#f6ecd2"/>`).join('')}<circle cx="260" cy="390" r="46" fill="#f3c969" opacity=".75"/>${table(1020, H, 580, '#5a3c2e')}<g transform="translate(520 640)"><rect x="-110" y="60" width="220" height="520" rx="34" fill="#2f5d62"/><rect x="-110" y="210" width="220" height="46" fill="#d9a441"/><path d="M-92 60 V-60 Q-92 -90 -60 -90 H60 Q92 -90 92 -60 V60Z" fill="#c9c2b4"/><rect x="-86" y="100" width="26" height="430" rx="13" fill="#fff" opacity=".16"/></g>${mug(860, 1160, 1.8, '#b8492f')}${mug(270, 1290, 1.7, '#e9dfcf')}`),
  '06-the-driveway': land(`${wall('#26324f', W, H)}<circle cx="260" cy="210" r="66" fill="#f3e6c0"/><path d="M0 820 H1600 V1200 H0Z" fill="#3b4a42"/><path d="M620 820 H1000 L1360 1200 H380Z" fill="#6c6a6e"/><g><path d="M560 460 L960 190 L1360 460Z" fill="#6b3024"/><rect x="610" y="456" width="700" height="370" fill="#d9c3a0"/><rect x="690" y="540" width="170" height="150" fill="#ffd98a"/><path d="M775 540V690M690 615H860" stroke="#f4ead8" stroke-width="10"/><rect x="1060" y="560" width="140" height="266" fill="#8a3d2a"/><circle cx="1130" cy="500" r="20" fill="#ffe7a8"/><circle cx="1130" cy="510" r="120" fill="#ffd98a" opacity=".2"/></g><g fill="#22332c"><circle cx="250" cy="640" r="170"/><rect x="232" y="740" width="36" height="120"/><circle cx="1480" cy="690" r="130"/><rect x="1466" y="760" width="28" height="90"/></g>`),
  '07-rosa-in-pajamas': port(`${wall('#efd2b8', H, W)}<path d="M0 0H1200V240H0Z" fill="#e4bd9c"/>${windowPane(760, 220, 300, 380, '#26324f', '<circle cx="190" cy="120" r="34" fill="#f3e6c0"/>')}${person(560, 830, 1.8, { ...ROSA, top: '#7f97b0', style: 'curly' }, '<g fill="#fff" opacity=".55"><circle cx="-90" cy="230" r="10"/><circle cx="-30" cy="280" r="10"/><circle cx="60" cy="240" r="10"/><circle cx="110" cy="310" r="10"/><circle cx="-120" cy="340" r="10"/><circle cx="0" cy="370" r="10"/></g>')}${mug(860, 1370, 1.7, '#d9a441')}`),
  '08-everyone-came': land(`${wall('#d98f62', W, H)}<path d="M0 90 Q400 210 800 100 T1600 90" stroke="#7a3b28" stroke-width="6" fill="none"/>${[120, 330, 560, 800, 1040, 1270, 1480].map((x, i) => `<path d="M${x - 40} ${130 + (i % 3) * 14} h80 l-40 80Z" fill="${['#f4e3bf', '#2f5d62', '#b8492f'][i % 3]}"/>`).join('')}${person(260, 520, 0.95, { hair: '#6e5a50', skin: '#d9a27c', top: '#41604f', style: 'short' })}${person(560, 500, 0.95, DANI)}${person(860, 480, 1, ROSA)}${person(1140, 520, 0.9, { hair: '#1f1512', skin: '#8a5a3f', top: '#d9a441', style: 'curly' })}${person(1410, 580, 0.78, { hair: '#7c4a28', skin: '#d9a27c', top: '#7f97b0', style: 'short' })}${table(830, W, 370)}${plate(330, 960, 110)}${plate(700, 1010, 120)}${plate(1080, 1000, 120)}${plate(1400, 960, 100)}`),
  '09-corner-piece': land(`${wall('#c7d3cc', W, H)}${table(640, W, 560, '#a86f45')}<g transform="translate(800 760) scale(1.6)"><ellipse cy="96" rx="290" ry="96" fill="#fbf5e9"/><ellipse cy="96" rx="240" ry="76" fill="none" stroke="#b8492f" stroke-width="7"/><path d="M-150 -60 L120 -110 L170 40 L-110 110Z" fill="#f3d9b6"/><path d="M-150 -60 L120 -110 L128 -86 L-144 -34Z" fill="#b8492f"/><path d="M-150 -60 L-60 -150 L200 -170 L120 -110Z" fill="#fffaf1"/><path d="M120 -110 L200 -170 L240 -20 L170 40Z" fill="#e6c79f"/><circle cx="40" cy="-140" r="24" fill="#b8492f"/></g>${mug(330, 800, 1.5, '#2f5d62')}<g transform="rotate(18 1330 900)" fill="#8f877d"><rect x="1320" y="720" width="18" height="330" rx="9"/><path d="M1296 640h12v90h12v-90h16v90h12v-90h12v110q-32 40 -64 0z"/></g>`),
  '10-my-own-place': land(`${wall('#b9c7cf', W, H)}${windowPane(180, 120, 620, 440, '#f2b98a', '<g fill="#6d5a70"><rect x="20" y="210" width="110" height="260"/><rect x="150" y="130" width="90" height="340"/><rect x="270" y="250" width="120" height="220"/><rect x="420" y="90" width="80" height="380"/><rect x="520" y="200" width="90" height="280"/></g><g fill="#ffe09a"><rect x="44" y="240" width="18" height="22"/><rect x="180" y="170" width="18" height="22"/><rect x="440" y="140" width="18" height="22"/><rect x="546" y="250" width="18" height="22"/><rect x="300" y="290" width="18" height="22"/></g>')}${person(1190, 500, 1.15, DANI)}${table(800, W, 400, '#c79a6b')}${plate(300, 930, 130)}${plate(690, 960, 130)}${plate(1090, 960, 135)}${plate(1420, 1060, 120, '#b8492f')}`),
  '11-on-the-porch': port(`${wall('#f0c792', H, W)}<circle cx="260" cy="330" r="130" fill="#fff0c4"/><path d="M0 720 Q400 600 820 700 T1200 680 V1600 H0Z" fill="#b98a58"/><g fill="#f4ead8"><rect x="60" y="0" width="54" height="1600"/><rect x="1086" y="0" width="54" height="1600"/><rect x="0" y="0" width="1200" height="70"/></g>${person(410, 900, 1.42, ROSA)}${person(800, 860, 1.42, DANI)}<g fill="#f4ead8"><rect y="1330" width="1200" height="44"/>${[180, 340, 500, 660, 820, 980].map((x) => `<rect x="${x}" y="1360" width="34" height="240"/>`).join('')}</g>`),
  '12-birthday': land(`${wall('#5a2f2a', W, H)}<circle cx="800" cy="640" r="620" fill="#e0964f" opacity=".35"/><circle cx="800" cy="700" r="400" fill="#f6c678" opacity=".32"/>${person(800, 470, 1.35, ROSA)}${table(930, W, 270, '#3d2019')}${cake(800, 890, 1.15)}`),
};

export async function buildPictures(dir: string) {
  mkdirSync(dir, { recursive: true });
  for (const [name, { w, h, body }] of Object.entries(PICTURES)) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}
      <defs><radialGradient id="v" r=".78"><stop offset=".55" stop-color="#2a1408" stop-opacity="0"/><stop offset="1" stop-color="#2a1408" stop-opacity=".34"/></radialGradient>
      <filter id="g"><feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="2" seed="7"/><feColorMatrix values="0 0 0 0 .3  0 0 0 0 .2  0 0 0 0 .1  .5 .5 0 0 -.38"/></filter></defs>
      <rect width="${w}" height="${h}" fill="url(#v)"/><rect width="${w}" height="${h}" filter="url(#g)" opacity=".5"/></svg>`;
    await sharp(Buffer.from(svg)).jpeg({ quality: 84, mozjpeg: true }).toFile(path.join(dir, `${name}.jpg`));
  }
}
