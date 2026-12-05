export type GifCategory =
  | 'Trending'
  | 'Funny'
  | 'Reaction'
  | 'Gaming'
  | 'Love & Friendship'
  | 'Celebration';

export type MemeCategory =
  | 'Trending Memes'
  | 'Funny Reaction'
  | 'Gaming Memes'
  | 'Friendship Memes';

export type EmojiCategory =
  | '3D Animated'
  | 'Premium Reaction'
  | 'Cute'
  | 'Funny'
  | 'Aesthetic'
  | 'Animated Stickers'
  | 'VIBE TRIBE Exclusive';

export interface GifAsset {
  id: string;
  title: string;
  category: GifCategory;
  tier: 'free' | 'premium';
  glyph: string;
  bgFrom: string;
  bgTo: string;
  accent: string;
  motionLabel: string;
}

export interface MemeAsset {
  id: string;
  title: string;
  category: MemeCategory;
  tier: 'free' | 'premium';
  topText: string;
  bottomText: string;
  glyph: string;
  bgFrom: string;
  bgTo: string;
}

export interface ExclusiveEmojiAsset {
  id: string;
  label: string;
  glyph: string;
  category: EmojiCategory;
  tier: 'free' | 'premium';
  animation: 'bounce' | 'pulse' | 'spin' | 'wiggle';
  glowColor: string;
}

const GIF_CATEGORY_SEEDS: Array<{
  category: GifCategory;
  bgFrom: string;
  bgTo: string;
  accent: string;
  glyphs: string[];
  phrases: string[];
}> = [
  {
    category: 'Trending',
    bgFrom: '#4C1D95',
    bgTo: '#BE185D',
    accent: '#F472B6',
    glyphs: ['🔥', '✨', '⚡', '👑', '🚀', '🪩', '💥', '🌟', '💎'],
    phrases: ['Main Character', 'Slay Mode', 'Vibe Check', 'Iconic Moment', 'Glow Up', 'Pure Fire', 'Trending #1', 'Zero Chill', 'Top Tier', 'Mic Drop'],
  },
  {
    category: 'Funny',
    bgFrom: '#7C2D12',
    bgTo: '#B45309',
    accent: '#FBBF24',
    glyphs: ['😂', '🤣', '💀', '🤡', '🫠', '🙃', '🤪', '😹', '🙈'],
    phrases: ['Dead Laughing', 'Bro What?!', 'I Cannot', 'Plot Twist', 'Side Eye', 'Oops My Bad', 'Brain Lag', 'Send Help', 'Chaos Energy', 'Too Real'],
  },
  {
    category: 'Reaction',
    bgFrom: '#1E3A8A',
    bgTo: '#4338CA',
    accent: '#38BDF8',
    glyphs: ['😮', '👏', '🙌', '💯', '👀', '🫡', '🤯', '🫶', '🤫'],
    phrases: ['Big W', 'Mind Blown', 'Respect 100', 'Wait A Sec', 'Standing Ovation', 'Facts Only', 'Say Less', 'Spill The Tea', 'Caught In 4K', 'Approved'],
  },
  {
    category: 'Gaming',
    bgFrom: '#064E3B',
    bgTo: '#0F172A',
    accent: '#10B981',
    glyphs: ['🎮', '🏆', '⚔️', '🎯', '🛡️', '🕹️', '🐉', '💣', '👾'],
    phrases: ['Clutch Win', 'GG EZ', 'Boss Fight', 'Headshot Pro', 'Level Up', 'MVP Squad', 'Respawn Now', 'OP Strats', 'Victory Royale', 'Speedrun'],
  },
  {
    category: 'Love & Friendship',
    bgFrom: '#831843',
    bgTo: '#581C87',
    accent: '#FB7185',
    glyphs: ['💖', '🫂', '🫶', '🥰', '🌹', '💞', '🤝', '💌', '✨'],
    phrases: ['Bestie Forever', 'Sending Hugs', 'Pure Love', 'My Tribe', 'Day One Homie', 'Heart Full', 'Always Got You', 'Golden Bond', 'Sweetest Vibe', 'Miss You'],
  },
  {
    category: 'Celebration',
    bgFrom: '#3B0764',
    bgTo: '#0369A1',
    accent: '#FDE047',
    glyphs: ['🥳', '🎉', '🎊', '🍾', '🥂', '🎂', '🎈', '🎇', '🏆'],
    phrases: ['Party Time', 'Happy Birthday', 'Cheers To Us', 'Big Congrats', 'Weekend Mode', 'Pop The Confetti', 'Cheers Squad', 'Milestone Hit', 'Victory Dance', 'Festival Vibes'],
  },
];

// Generate 510 distinct GIFs (85 per category x 6 categories = 510)
export const GIF_LIBRARY: GifAsset[] = GIF_CATEGORY_SEEDS.flatMap((seed) => {
  const items: GifAsset[] = [];
  for (let i = 0; i < 85; i++) {
    const phrase = seed.phrases[i % seed.phrases.length];
    const variant = Math.floor(i / seed.phrases.length) + 1;
    const glyph = seed.glyphs[i % seed.glyphs.length];
    const slug = seed.category.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    items.push({
      id: `gif-${slug}-${i + 1}`,
      title: variant > 1 ? `${phrase} #${variant}` : phrase,
      category: seed.category,
      tier: i < 5 ? 'free' : 'premium', // 30 free starter GIFs, 480 premium GIFs
      glyph,
      bgFrom: seed.bgFrom,
      bgTo: seed.bgTo,
      accent: seed.accent,
      motionLabel: i % 3 === 0 ? 'LOOP' : i % 3 === 1 ? 'PULSE' : 'BOUNCE',
    });
  }
  return items;
});

const MEME_CATEGORY_SEEDS: Array<{
  category: MemeCategory;
  bgFrom: string;
  bgTo: string;
  glyphs: string[];
  templates: Array<[string, string]>;
}> = [
  {
    category: 'Trending Memes',
    bgFrom: '#1E1B4B',
    bgTo: '#312E81',
    glyphs: ['😎', '📈', '🔥', '👀', '📸'],
    templates: [
      ['ME AT 2 AM', 'STILL SCROLLING REELS'],
      ['MONDAY MORNING', 'ME PRETENDING IM FINE'],
      ['POV:', 'THE GROUP CHAT WAKES UP'],
      ['ZERO BUDGET', '100% CONFIDENCE'],
      ['NEW UPDATE DROPPED', 'TIME TO GLOW UP'],
      ['WHEN THE WIFI', 'DROPS TO 1 BAR'],
      ['MAIN CHARACTER', 'ENERGY UNLOCKED'],
      ['WAIT A MINUTE', 'WHO ARE YOU'],
      ['COFFEE FIRST', 'ADULTING LATER'],
      ['EVERYONE CHILL', 'THE ICON ARRIVED'],
    ],
  },
  {
    category: 'Funny Reaction',
    bgFrom: '#7C2D12',
    bgTo: '#451A03',
    glyphs: ['💀', '🤡', '😂', '🫠', '🙃'],
    templates: [
      ['WHEN SOMEONE SAYS', 'WE NEED TO TALK'],
      ['MY LAST BRAIN CELL', 'DURING EXAMS'],
      ['ME AFTER SAYING', 'ONE LAST EPISODE'],
      ['SAVING MONEY', 'VS FOOD DELIVERY'],
      ['WHAT I TYPED', 'VS WHAT I MEANT'],
      ['ALARM AT 7 AM', 'SNOOZE 14 TIMES'],
      ['EXPECTATION', 'REALITY CHECK'],
      ['STOP CALLING ME OUT', 'LIKE THAT'],
      ['CAUGHT LAUGHING', 'IN A SERIOUS MEETING'],
      ['HOLD MY CHAI', 'WATCH THIS'],
    ],
  },
  {
    category: 'Gaming Memes',
    bgFrom: '#064E3B',
    bgTo: '#022C22',
    glyphs: ['🎮', '👾', '🏆', '⚔️', '🕹️'],
    templates: [
      ['1 HP LEFT', 'CLUTCH OR KICK'],
      ['LAG SPIKE HIT', 'EXACTLY IN FINAL CIRCLE'],
      ['JUST ONE MORE MATCH', 'SAYS AT 3:30 AM'],
      ['TEAMMATES RUSHED', 'WITHOUT SMOKES AGAIN'],
      ['LOOTING ALL GAME', 'DYING TO FIRST SHOT'],
      ['PING 999MS', 'TELEPORTING TO LOBBY'],
      ['NOOB TO PRO', 'IN 5 MINUTES'],
      ['WHEN CONTROLLER', 'DISCONNECTS MID FIGHT'],
      ['CARRIED THE SQUAD', 'STILL GOT NO LOOT'],
      ['GG EZ', 'HANDS WERE SHAKING'],
    ],
  },
  {
    category: 'Friendship Memes',
    bgFrom: '#701A75',
    bgTo: '#3B0764',
    glyphs: ['🫂', '💖', '🤝', '🫶', '🥳'],
    templates: [
      ['ME AND BESTIE', 'SHARING ONE BRAINCELL'],
      ['SENDING REELS', 'IS OUR LOVE LANGUAGE'],
      ['IF I GO DOWN', 'YOU COME WITH ME'],
      ['5 MINUTES AWAY', 'STILL IN SHOWER'],
      ['OUR GROUP CHAT', 'CANNOT BE LEAKED'],
      ['REAL FRIENDS', 'NEVER LET YOU TEXT EX'],
      ['SQUAD REUNION', 'ZERO FILTER CHAOS'],
      ['BESTIE DETECTED', 'MOOD UPGRADED'],
      ['ONE CALL AWAY', '24/7 SUPPORT'],
      ['RIDE OR DIE', 'SINCE DAY ONE'],
    ],
  },
];

// Generate 300 distinct Memes (75 per category x 4 categories = 300)
export const MEME_LIBRARY: MemeAsset[] = MEME_CATEGORY_SEEDS.flatMap((seed) => {
  const items: MemeAsset[] = [];
  for (let i = 0; i < 75; i++) {
    const [topText, bottomText] = seed.templates[i % seed.templates.length];
    const edition = Math.floor(i / seed.templates.length) + 1;
    const slug = seed.category.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    items.push({
      id: `meme-${slug}-${i + 1}`,
      title: edition > 1 ? `${topText} (${edition})` : topText,
      category: seed.category,
      tier: i < 5 ? 'free' : 'premium', // 20 free + 280 premium
      topText,
      bottomText: edition > 1 ? `${bottomText} · PT.${edition}` : bottomText,
      glyph: seed.glyphs[i % seed.glyphs.length],
      bgFrom: seed.bgFrom,
      bgTo: seed.bgTo,
    });
  }
  return items;
});

const EMOJI_SEEDS: Array<{ category: EmojiCategory; glowColor: string; animation: 'bounce' | 'pulse' | 'spin' | 'wiggle'; items: Array<[string, string]> }> = [
  {
    category: '3D Animated',
    glowColor: '#A855F7',
    animation: 'bounce',
    items: [
      ['🤩', 'Starstruck 3D'], ['🥳', 'Party 3D'], ['🚀', 'Rocket 3D'], ['💎', 'Diamond 3D'], ['👑', 'Crown 3D'],
      ['🔥', 'Flame 3D'], ['🪩', 'Disco 3D'], ['⚡', 'Bolt 3D'], ['🌈', 'Rainbow 3D'], ['🫧', 'Bubble 3D'],
      ['🦄', 'Unicorn 3D'], ['🛸', 'UFO 3D'], ['🎯', 'Target 3D'], ['🏆', 'Trophy 3D'], ['💫', 'Orbit 3D'], ['🌟', 'Nova 3D'],
    ],
  },
  {
    category: 'Premium Reaction',
    glowColor: '#38BDF8',
    animation: 'pulse',
    items: [
      ['🫡', 'Salute'], ['🫶', 'Heart Hands'], ['💯', '100 Pure'], ['👏', 'Bravo'], ['🤯', 'Mindblown'],
      ['🥹', 'Touched'], ['👀', 'Watching'], ['🤝', 'Deal'], ['🙌', 'Celebrate'], ['😮‍💨', 'Relieved'],
      ['🤫', 'Secret'], ['🫠', 'Melting'], ['🤌', 'Perfection'], ['🫰', 'Finger Heart'], ['💪', 'Strong'], ['🧠', 'Big Brain'],
    ],
  },
  {
    category: 'Cute',
    glowColor: '#F472B6',
    animation: 'wiggle',
    items: [
      ['🧸', 'Teddy'], ['🍓', 'Berry'], ['🎀', 'Ribbon'], ['🐱', 'Kitty'], ['🦋', 'Butterfly'],
      ['🌸', 'Blossom'], ['🐰', 'Bunny'], ['🐥', 'Chicky'], ['🍰', 'Cake'], ['🧁', 'Cupcake'],
      ['🌷', 'Tulip'], ['🐶', 'Puppy'], ['🍭', 'Candy'], ['☁️', 'Cloudy'], ['🐼', 'Panda'], ['🦊', 'Foxy'],
    ],
  },
  {
    category: 'Funny',
    glowColor: '#FBBF24',
    animation: 'wiggle',
    items: [
      ['🤡', 'Clown Mode'], ['💀', 'I Am Dead'], ['🤣', 'ROFL'], ['🙃', 'Upside Down'], ['🤪', 'Goofy'],
      ['🤓', 'Actually'], ['💩', 'Oops'], ['🐸', 'Sipping Tea'], ['🐒', 'Monkeying'], ['👻', 'Boo'],
      ['🦖', 'Rawr'], ['👀', 'Side Eye'], ['🫠', 'Brain Melt'], ['😵‍💫', 'Dizzy'], ['😹', 'Cat Laugh'], ['🫥', 'Invisible'],
    ],
  },
  {
    category: 'Aesthetic',
    glowColor: '#C084FC',
    animation: 'pulse',
    items: [
      ['🌙', 'Crescent'], ['✨', 'Sparkles'], ['🕯️', 'Candle'], ['🪞', 'Mirror'], ['🕊️', 'Dove'],
      ['🐚', 'Shell'], ['🍷', 'Velvet'], ['🥀', 'Dark Rose'], ['🎧', 'Lo-Fi'], ['📸', '35mm'],
      ['🎞️', 'Film'], ['🌊', 'Wave'], ['🪐', 'Saturn'], ['🔮', 'Crystal'], ['🪷', 'Lotus'], ['🪽', 'Angel Wing'],
    ],
  },
  {
    category: 'Animated Stickers',
    glowColor: '#10B981',
    animation: 'spin',
    items: [
      ['💿', 'Spin Disc'], ['🎡', 'Ferris Wheel'], ['🌀', 'Hypno'], ['🌟', 'Star Burst'], ['🎇', 'Firework'],
      ['🪅', 'Pinata'], ['🎁', 'Gift Box'], ['🪩', 'Mirror Ball'], ['🛸', 'Hover'], ['🪁', 'Kite'],
      ['🎭', 'Drama'], ['🎪', 'Circus'], ['🛎️', 'Ring Bell'], ['🎲', 'Lucky Roll'], ['⏳', 'Time Warp'], ['🧭', 'Compass'],
    ],
  },
  {
    category: 'VIBE TRIBE Exclusive',
    glowColor: '#EC4899',
    animation: 'bounce',
    items: [
      ['👑', 'Tribe Royalty'], ['💜', 'Tribe Heart'], ['🧿', 'Nazar Shield'], ['🪻', 'Violet Vibe'], ['⚜️', 'Tribe Crest'],
      ['🔱', 'Tribe Trident'], ['🌠', 'Shooting Vibe'], ['🦚', 'Peacock Pride'], ['🪅', 'Tribe Bash'], ['🪪', 'VIP Pass'],
      ['💎', 'Tribe Gem'], ['💠', 'Tribe Star'], ['🏵️', 'Tribe Seal'], ['🥂', 'Tribe Toast'], ['🎙️', 'Tribe Live'], ['☑️', 'Vibe Check'],
    ],
  },
];

// 7 x 16 = 112 Exclusive Emojis & Stickers
export const EXCLUSIVE_EMOJIS: ExclusiveEmojiAsset[] = EMOJI_SEEDS.flatMap((group) =>
  group.items.map(([glyph, label], idx) => ({
    id: `emoji-${group.category.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${idx + 1}`,
    label,
    glyph,
    category: group.category,
    tier: idx < 2 ? 'free' : 'premium', // 14 free + 98 premium
    animation: group.animation,
    glowColor: group.glowColor,
  }))
);

export function canAccessMediaAsset(tier: 'free' | 'premium', isPremium: boolean): boolean {
  return tier === 'free' || isPremium;
}

export function buildGifPreviewDataUri(gif: Pick<GifAsset, 'title' | 'category' | 'glyph' | 'bgFrom' | 'bgTo' | 'accent' | 'motionLabel'>): string {
  const safe = (v: string) => v.replace(/[<>&"']/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${safe(gif.bgFrom)}"/>
        <stop offset="100%" stop-color="${safe(gif.bgTo)}"/>
      </linearGradient>
    </defs>
    <rect width="320" height="200" rx="18" fill="url(#g)"/>
    <circle cx="265" cy="40" r="46" fill="${safe(gif.accent)}" opacity="0.22"/>
    <circle cx="52" cy="162" r="36" fill="${safe(gif.accent)}" opacity="0.16"/>
    <rect x="14" y="14" width="44" height="22" rx="8" fill="rgba(0,0,0,0.45)"/>
    <text x="36" y="29" text-anchor="middle" font-family="sans-serif" font-size="11" font-weight="800" fill="${safe(gif.accent)}">GIF</text>
    <text x="298" y="29" text-anchor="end" font-family="sans-serif" font-size="10" font-weight="700" fill="#E2E8F0">${safe(gif.motionLabel)}</text>
    <text x="160" y="106" text-anchor="middle" font-size="56">${safe(gif.glyph)}</text>
    <text x="160" y="156" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="800" fill="#FFFFFF">${safe(gif.title)}</text>
    <text x="160" y="178" text-anchor="middle" font-family="sans-serif" font-size="11" fill="#CBD5E1">${safe(gif.category)} · VIBE TRIBE</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function buildMemePreviewDataUri(meme: Pick<MemeAsset, 'topText' | 'bottomText' | 'glyph' | 'bgFrom' | 'bgTo' | 'category'>): string {
  const safe = (v: string) => v.replace(/[<>&"']/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="220" viewBox="0 0 320 220">
    <defs>
      <linearGradient id="m" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${safe(meme.bgFrom)}"/>
        <stop offset="100%" stop-color="${safe(meme.bgTo)}"/>
      </linearGradient>
    </defs>
    <rect width="320" height="220" rx="18" fill="url(#m)"/>
    <rect x="12" y="12" width="296" height="196" rx="14" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="2"/>
    <text x="160" y="42" text-anchor="middle" font-family="Impact,sans-serif" font-size="18" font-weight="900" fill="#FFFFFF" stroke="#000000" stroke-width="0.7">${safe(meme.topText)}</text>
    <text x="160" y="124" text-anchor="middle" font-size="60">${safe(meme.glyph)}</text>
    <text x="160" y="180" text-anchor="middle" font-family="Impact,sans-serif" font-size="17" font-weight="900" fill="#FDE047" stroke="#000000" stroke-width="0.7">${safe(meme.bottomText)}</text>
    <text x="160" y="201" text-anchor="middle" font-family="sans-serif" font-size="10" fill="#CBD5E1">MEME · ${safe(meme.category)}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export type ParsedRichMediaItem =
  | { kind: 'gif'; id: string; title: string; glyph: string; category: GifCategory; bgFrom: string; bgTo: string; accent: string }
  | { kind: 'meme'; id: string; topText: string; bottomText: string; glyph: string; category: MemeCategory; bgFrom: string; bgTo: string }
  | { kind: 'emoji'; id: string; glyph: string; label: string; animation: string; glowColor: string }
  | { kind: 'usermeme'; id: string; title: string; url: string };

export function encodeRichMediaToken(item: ParsedRichMediaItem): string {
  const esc = (s: string) => s.replace(/[\[\]|]/g, ' ').trim();
  if (item.kind === 'gif') {
    return `[vt-gif|${esc(item.id)}|${esc(item.title)}|${esc(item.glyph)}|${esc(item.category)}|${esc(item.bgFrom)}|${esc(item.bgTo)}|${esc(item.accent)}]`;
  }
  if (item.kind === 'meme') {
    return `[vt-meme|${esc(item.id)}|${esc(item.topText)}|${esc(item.bottomText)}|${esc(item.glyph)}|${esc(item.category)}|${esc(item.bgFrom)}|${esc(item.bgTo)}]`;
  }
  if (item.kind === 'usermeme') {
    return `[vt-usermeme|${esc(item.id)}|${esc(item.title)}|${esc(item.url)}]`;
  }
  return `[vt-emoji|${esc(item.id)}|${esc(item.glyph)}|${esc(item.label)}|${esc(item.animation)}|${esc(item.glowColor)}]`;
}

export function extractRichMediaFromText(text: string): { cleanText: string; items: ParsedRichMediaItem[] } {
  const items: ParsedRichMediaItem[] = [];
  const tokenRegex = /\[(vt-gif|vt-meme|vt-emoji|vt-usermeme)\|([^\]]+)\]/g;
  const cleanText = text
    .replace(tokenRegex, (_full, tag: string, payload: string) => {
      const parts = payload.split('|');
      if (tag === 'vt-gif' && parts.length >= 7) {
        items.push({
          kind: 'gif',
          id: parts[0],
          title: parts[1],
          glyph: parts[2],
          category: (parts[3] as GifCategory) || 'Trending',
          bgFrom: parts[4] || '#4C1D95',
          bgTo: parts[5] || '#BE185D',
          accent: parts[6] || '#F472B6',
        });
      } else if (tag === 'vt-meme' && parts.length >= 7) {
        items.push({
          kind: 'meme',
          id: parts[0],
          topText: parts[1],
          bottomText: parts[2],
          glyph: parts[3],
          category: (parts[4] as MemeCategory) || 'Trending Memes',
          bgFrom: parts[5] || '#1E1B4B',
          bgTo: parts[6] || '#312E81',
        });
      } else if (tag === 'vt-emoji' && parts.length >= 5) {
        items.push({
          kind: 'emoji',
          id: parts[0],
          glyph: parts[1],
          label: parts[2],
          animation: parts[3] || 'bounce',
          glowColor: parts[4] || '#A855F7',
        });
      } else if (tag === 'vt-usermeme' && parts.length >= 3) {
        items.push({
          kind: 'usermeme',
          id: parts[0],
          title: parts[1],
          url: parts[2],
        });
      }
      return '';
    })
    .trim();

  return { cleanText, items };
}
