type HairStyle = 'short' | 'long' | 'bun' | 'curly' | 'beanie' | 'side' | 'buzz';
type Accessory = 'none' | 'glasses' | 'earrings' | 'freckles' | 'beard';

interface AvatarVariant {
  key: string;
  name: string;
  background: [string, string];
  skin: string;
  hair: string;
  shirt: string;
  accent: string;
  hairStyle: HairStyle;
  accessory: Accessory;
}

function hairMarkup(variant: AvatarVariant): string {
  const { hair, accent, hairStyle } = variant;
  const cap = `<path d="M74 104a46 46 0 0 1 92 0c-6-18-24-30-46-30s-40 12-46 30Z" fill="${hair}"/>`;

  switch (hairStyle) {
    case 'short':
      return cap;
    case 'buzz':
      return `<path d="M78 100c4-20 20-32 42-32s38 12 42 32c-10-8-25-13-42-13s-32 5-42 13Z" fill="${hair}"/>`;
    case 'side':
      return `${cap}<path d="M78 96c8-16 24-26 44-28-4 12-18 22-44 28Z" fill="${accent}" opacity=".28"/>`;
    case 'long':
      return `<path d="M74 104a46 46 0 0 1 92 0v26c0 10-6 18-16 20h-6c6-12 8-28 6-46-10 8-30 10-44 2-2 14-2 30 2 44h-6c-10-2-16-10-16-20Z" fill="${hair}"/>`;
    case 'bun':
      return `${cap}<circle cx="120" cy="52" r="17" fill="${hair}"/><rect x="108" y="56" width="24" height="8" rx="4" fill="${accent}" opacity=".45"/>`;
    case 'curly':
      return `<g fill="${hair}">${cap}<circle cx="88" cy="76" r="16"/><circle cx="110" cy="64" r="17"/><circle cx="134" cy="64" r="17"/><circle cx="154" cy="78" r="15"/></g>`;
    case 'beanie':
      return `<path d="M72 102a48 48 0 0 1 96 0Z" fill="${hair}"/><rect x="66" y="96" width="108" height="18" rx="9" fill="${accent}"/><circle cx="120" cy="50" r="12" fill="${accent}"/>`;
  }
}

function accessoryMarkup(variant: AvatarVariant): string {
  const { accent, hair, accessory } = variant;

  switch (accessory) {
    case 'glasses':
      return `<g fill="none" stroke="#233" stroke-width="4"><circle cx="102" cy="106" r="15"/><circle cx="138" cy="106" r="15"/><path d="M117 106h6"/></g>`;
    case 'earrings':
      return `<circle cx="72" cy="118" r="5" fill="${accent}"/><circle cx="168" cy="118" r="5" fill="${accent}"/>`;
    case 'freckles':
      return `<g fill="#a4573f" opacity=".55"><circle cx="92" cy="116" r="2"/><circle cx="98" cy="120" r="2"/><circle cx="142" cy="116" r="2"/><circle cx="148" cy="120" r="2"/></g>`;
    case 'beard':
      return `<path d="M86 114c2 24 16 36 34 36s32-12 34-36c-6 12-18 18-34 18s-28-6-34-18Z" fill="${hair}" opacity=".9"/>`;
    case 'none':
      return '';
  }
}

function buildAvatarSvg(variant: AvatarVariant): string {
  const [from, to] = variant.background;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" role="img" aria-label="${variant.name}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${from}"/>
      <stop offset="1" stop-color="${to}"/>
    </linearGradient>
  </defs>
  <rect width="240" height="240" fill="url(#bg)"/>
  <circle cx="196" cy="42" r="16" fill="#fff" opacity=".16"/>
  <circle cx="44" cy="182" r="26" fill="#fff" opacity=".1"/>
  <circle cx="120" cy="120" r="96" fill="#fff" opacity=".1"/>
  <rect x="106" y="130" width="28" height="30" rx="14" fill="${variant.skin}"/>
  <path d="M120 152c-38 0-66 28-74 76h148c-8-48-36-76-74-76Z" fill="${variant.shirt}"/>
  <path d="M104 153c4 10 10 16 16 16s12-6 16-16l-8-4-8 10-8-10Z" fill="#fff" opacity=".7"/>
  <circle cx="74" cy="104" r="10" fill="${variant.skin}"/>
  <circle cx="166" cy="104" r="10" fill="${variant.skin}"/>
  <circle cx="120" cy="104" r="46" fill="${variant.skin}"/>
  ${hairMarkup(variant)}
  ${accessoryMarkup(variant)}
  <circle cx="103" cy="103" r="5" fill="#2b2b2b"/>
  <circle cx="137" cy="103" r="5" fill="#2b2b2b"/>
  <circle cx="101" cy="101" r="1.6" fill="#fff" opacity=".85"/>
  <circle cx="135" cy="101" r="1.6" fill="#fff" opacity=".85"/>
  <path d="M108 121c7 7 17 7 24 0" stroke="#8c4a3f" stroke-width="4" fill="none" stroke-linecap="round"/>
</svg>`;
}

const VARIANTS: AvatarVariant[] = [
  {
    key: 'sol',
    name: 'Sol',
    background: ['#ffb347', '#ff7e5f'],
    skin: '#f3c6a5',
    hair: '#5b3a29',
    shirt: '#2f6f6b',
    accent: '#ffd166',
    hairStyle: 'short',
    accessory: 'freckles',
  },
  {
    key: 'mar',
    name: 'Mar',
    background: ['#56ccf2', '#2f80ed'],
    skin: '#e8b48a',
    hair: '#2b2b2b',
    shirt: '#f2c94c',
    accent: '#ffffff',
    hairStyle: 'long',
    accessory: 'earrings',
  },
  {
    key: 'bosque',
    name: 'Bosque',
    background: ['#a8e063', '#56ab2f'],
    skin: '#c98a63',
    hair: '#3a2418',
    shirt: '#f4f1de',
    accent: '#ffffff',
    hairStyle: 'curly',
    accessory: 'beard',
  },
  {
    key: 'atardecer',
    name: 'Atardecer',
    background: ['#f78ca0', '#f9748f'],
    skin: '#f6d1b5',
    hair: '#b5651d',
    shirt: '#4a4e69',
    accent: '#ffe066',
    hairStyle: 'bun',
    accessory: 'none',
  },
  {
    key: 'noche',
    name: 'Noche',
    background: ['#667eea', '#764ba2'],
    skin: '#8d5524',
    hair: '#1b1b1b',
    shirt: '#f2e9e4',
    accent: '#ffd166',
    hairStyle: 'short',
    accessory: 'glasses',
  },
  {
    key: 'menta',
    name: 'Menta',
    background: ['#84fab0', '#8fd3f4'],
    skin: '#f1c27d',
    hair: '#6f4e37',
    shirt: '#2d6a4f',
    accent: '#ffffff',
    hairStyle: 'side',
    accessory: 'none',
  },
  {
    key: 'coral',
    name: 'Coral',
    background: ['#ff9a9e', '#fecfef'],
    skin: '#e0ac69',
    hair: '#2e1a12',
    shirt: '#7b2cbf',
    accent: '#ffffff',
    hairStyle: 'long',
    accessory: 'freckles',
  },
  {
    key: 'lavanda',
    name: 'Lavanda',
    background: ['#a18cd1', '#fbc2eb'],
    skin: '#ffdbac',
    hair: '#d4a373',
    shirt: '#3a86ff',
    accent: '#ffffff',
    hairStyle: 'bun',
    accessory: 'glasses',
  },
  {
    key: 'oceano',
    name: 'Océano',
    background: ['#00c6ff', '#0072ff'],
    skin: '#c68642',
    hair: '#0f0f0f',
    shirt: '#ffbe0b',
    accent: '#ffffff',
    hairStyle: 'buzz',
    accessory: 'earrings',
  },
  {
    key: 'limon',
    name: 'Limón',
    background: ['#f6d365', '#fda085'],
    skin: '#f3c6a5',
    hair: '#4a3125',
    shirt: '#264653',
    accent: '#e76f51',
    hairStyle: 'beanie',
    accessory: 'none',
  },
  {
    key: 'cielo',
    name: 'Cielo',
    background: ['#89f7fe', '#66a6ff'],
    skin: '#d9a066',
    hair: '#5a3825',
    shirt: '#ef476f',
    accent: '#ffffff',
    hairStyle: 'curly',
    accessory: 'glasses',
  },
  {
    key: 'tierra',
    name: 'Tierra',
    background: ['#d4a373', '#8b5e34'],
    skin: '#a86b3c',
    hair: '#2b1b12',
    shirt: '#e9edc9',
    accent: '#fefae0',
    hairStyle: 'short',
    accessory: 'beard',
  },
];

export const DEFAULT_AVATARS = VARIANTS.map((variant) => ({
  key: `default-${variant.key}`,
  name: variant.name,
  filename: `default-${variant.key}.svg`,
  svg: buildAvatarSvg(variant),
}));
