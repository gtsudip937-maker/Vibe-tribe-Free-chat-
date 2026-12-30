export type SfxCategory = 'All' | 'Viral' | 'Transitions' | 'Camera & UI' | 'Vibe & Crowd';

export interface ReelSoundEffect {
  id: string;
  title: string;
  category: Exclude<SfxCategory, 'All'>;
  emoji: string;
  durationSec: number;
  description: string;
  moodGradient: [string, string];
}

export const SFX_CATEGORIES: ReadonlyArray<SfxCategory> = [
  'All',
  'Viral',
  'Transitions',
  'Camera & UI',
  'Vibe & Crowd',
];

export const REEL_SOUND_EFFECTS: ReelSoundEffect[] = [
  // Viral & Comedy
  { id: 'vine_boom', title: 'Vine Boom', category: 'Viral', emoji: '💥', durationSec: 2, description: 'Heavy dramatic meme bass hit', moodGradient: ['#7C3AED', '#EC4899'] },
  { id: 'airhorn', title: 'Airhorn Hype', category: 'Viral', emoji: '📯', durationSec: 2, description: 'Classic MLG / party horn blast', moodGradient: ['#F59E0B', '#EF4444'] },
  { id: 'drumroll_hit', title: 'Drumroll Ba-Dum', category: 'Viral', emoji: '🥁', durationSec: 2, description: 'Comedy punchline snare hit', moodGradient: ['#F97316', '#EC4899'] },
  { id: 'sad_trombone', title: 'Fail Trombone', category: 'Viral', emoji: '🎺', durationSec: 3, description: 'Funny wah-wah fail melody', moodGradient: ['#6366F1', '#475569'] },
  { id: 'record_scratch', title: 'Record Stop', category: 'Viral', emoji: '🛑', durationSec: 1, description: 'Sudden plot-twist freeze sound', moodGradient: ['#EC4899', '#8B5CF6'] },
  { id: 'bruh_drop', title: 'Deep Bruh Drop', category: 'Viral', emoji: '🗿', durationSec: 2, description: 'Slow low-pitch reaction boom', moodGradient: ['#334155', '#0F172A'] },
  { id: 'plot_twist', title: 'Plot Twist Sting', category: 'Viral', emoji: '😱', durationSec: 2, description: 'Shocking suspense chord stab', moodGradient: ['#991B1B', '#1E1B4B'] },
  { id: 'crowd_cheer', title: 'Crowd Win Surge', category: 'Viral', emoji: '🙌', durationSec: 3, description: 'Bright uplifting celebration wash', moodGradient: ['#10B981', '#06B6D4'] },

  // Transitions & Drops
  { id: 'whoosh_fast', title: 'Fast Whoosh', category: 'Transitions', emoji: '💨', durationSec: 1, description: 'Crisp swipe transition swoosh', moodGradient: ['#06B6D4', '#3B82F6'] },
  { id: 'bass_drop', title: 'Hard Bass Drop', category: 'Transitions', emoji: '🔊', durationSec: 2, description: 'EDM & gym reel sub drop', moodGradient: ['#8B5CF6', '#EC4899'] },
  { id: 'sub_impact', title: 'Sub Impact Hit', category: 'Transitions', emoji: '⚡', durationSec: 2, description: 'Deep trailer entry boom', moodGradient: ['#4F46E5', '#0F172A'] },
  { id: 'riser_sweep', title: 'Tension Riser', category: 'Transitions', emoji: '📈', durationSec: 3, description: 'Smooth upward buildup sweep', moodGradient: ['#EC4899', '#F59E0B'] },
  { id: 'glitch_zap', title: 'Glitch Zap', category: 'Transitions', emoji: '👾', durationSec: 1, description: 'Cyberpunk digital cut stutter', moodGradient: ['#22D3EE', '#A855F7'] },
  { id: 'reverse_swell', title: 'Reverse Swell', category: 'Transitions', emoji: '🌀', durationSec: 2, description: 'Dreamy pre-reveal swell', moodGradient: ['#6366F1', '#EC4899'] },
  { id: 'cinematic_hit', title: 'Cinema Boom', category: 'Transitions', emoji: '🎬', durationSec: 3, description: 'Epic hero reveal hit', moodGradient: ['#1E1B4B', '#F43F5E'] },

  // Camera & UI
  { id: 'camera_shutter', title: 'Camera Shutter', category: 'Camera & UI', emoji: '📸', durationSec: 1, description: 'Crisp DSLR photo snap click', moodGradient: ['#94A3B8', '#334155'] },
  { id: 'notif_ding', title: 'Notification Ding', category: 'Camera & UI', emoji: '🔔', durationSec: 1, description: 'Clean bright message chime', moodGradient: ['#38BDF8', '#6366F1'] },
  { id: 'cash_register', title: 'Ka-Ching Coin', category: 'Camera & UI', emoji: '💰', durationSec: 2, description: 'Money / sale success sparkle', moodGradient: ['#10B981', '#F59E0B'] },
  { id: 'pop_bubble', title: 'Bubble Pop', category: 'Camera & UI', emoji: '🫧', durationSec: 1, description: 'Cute caption reveal pop', moodGradient: ['#F472B6', '#C084FC'] },
  { id: 'sparkle_chime', title: 'Magic Sparkle', category: 'Camera & UI', emoji: '✨', durationSec: 2, description: 'Glow-up & aesthetic shimmer', moodGradient: ['#FDE047', '#EC4899'] },
  { id: 'typing_click', title: 'Key Click Beat', category: 'Camera & UI', emoji: '⌨️', durationSec: 1, description: 'Crisp rhythmic tap clicks', moodGradient: ['#64748B', '#1E293B'] },
  { id: 'heartbeat', title: 'Heartbeat Pulse', category: 'Camera & UI', emoji: '💓', durationSec: 3, description: 'Double-thump suspense pulse', moodGradient: ['#F43F5E', '#881337'] },
  { id: 'clock_tick', title: 'Clock Countdown', category: 'Camera & UI', emoji: '⏰', durationSec: 3, description: 'Clean ticking timer pulse', moodGradient: ['#F59E0B', '#78350F'] },

  // Vibe & Crowd
  { id: 'thunder_clap', title: 'Thunder Clap', category: 'Vibe & Crowd', emoji: '⛈️', durationSec: 3, description: 'Stormy dramatic rumble hit', moodGradient: ['#334155', '#4F46E5'] },
  { id: 'victory_fanfare', title: 'Victory Fanfare', category: 'Vibe & Crowd', emoji: '🏆', durationSec: 3, description: 'Bright winner arpeggio chord', moodGradient: ['#FBBF24', '#10B981'] },
  { id: 'warning_beep', title: 'Alert Siren Ping', category: 'Vibe & Crowd', emoji: '🚨', durationSec: 2, description: 'Urgent double attention beep', moodGradient: ['#EF4444', '#F97316'] },
  { id: 'laser_pew', title: 'Laser Pew', category: 'Vibe & Crowd', emoji: '🔫', durationSec: 1, description: 'Retro arcade sci-fi zap', moodGradient: ['#06B6D4', '#8B5CF6'] },
  { id: 'vinyl_pop', title: 'Lo-Fi Vinyl Start', category: 'Vibe & Crowd', emoji: '📀', durationSec: 2, description: 'Warm nostalgic record start', moodGradient: ['#A78BFA', '#6366F1'] },
];

export type DialogueCategory = 'All' | 'Attitude' | 'Love' | 'Comedy' | 'Motivation' | 'Friendship';

export interface ReelDialogueItem {
  id: string;
  title: string;
  line: string;
  category: Exclude<DialogueCategory, 'All'>;
  language: 'Hindi' | 'English';
  emoji: string;
  moodGradient: [string, string];
}

export const DIALOGUE_CATEGORIES: ReadonlyArray<DialogueCategory> = [
  'All',
  'Attitude',
  'Love',
  'Comedy',
  'Motivation',
  'Friendship',
];

export const REEL_DIALOGUES: ReelDialogueItem[] = [
  // Attitude
  { id: 'att_khiladi', title: 'Apna Time Fix Hai', line: 'Hum bheed ka hissa nahi, apna raasta khud banate hain.', category: 'Attitude', language: 'Hindi', emoji: '👑', moodGradient: ['#8B5CF6', '#EC4899'] },
  { id: 'att_silence', title: 'Silent Move', line: 'Shoor machane se kuch nahi hota, kamyabi khud bolti hai.', category: 'Attitude', language: 'Hindi', emoji: '🔥', moodGradient: ['#F97316', '#DC2626'] },
  { id: 'att_level', title: 'Different Level', line: 'I stopped explaining myself and started upgrading my circle.', category: 'Attitude', language: 'English', emoji: '⚡', moodGradient: ['#06B6D4', '#6366F1'] },
  { id: 'att_respect', title: 'Respect First', line: 'Dosti dil se hoti hai, matlab se nahi.', category: 'Attitude', language: 'Hindi', emoji: '😎', moodGradient: ['#3B82F6', '#8B5CF6'] },
  { id: 'att_crown', title: 'Energy Speaks', line: 'Your vibe introduces you before you even say a word.', category: 'Attitude', language: 'English', emoji: '✨', moodGradient: ['#EC4899', '#F59E0B'] },

  // Love
  { id: 'love_sukoon', title: 'Tu Mera Sukoon', line: 'Hazaaron log mile zindagi mein, par sukoon sirf tere saath mila.', category: 'Love', language: 'Hindi', emoji: '💖', moodGradient: ['#F43F5E', '#EC4899'] },
  { id: 'love_smile', title: 'Woh Ek Muskaan', line: 'Teri ek muskaan ke aage, duniya ki saari fikar haar jaati hai.', category: 'Love', language: 'Hindi', emoji: '🥰', moodGradient: ['#FB7185', '#C084FC'] },
  { id: 'love_forever', title: 'Always You', line: 'In every lifetime, I would still find my way back to you.', category: 'Love', language: 'English', emoji: '🌹', moodGradient: ['#BE123C', '#7C3AED'] },
  { id: 'love_rain', title: 'Baarish Aur Chai', line: 'Ek shaam, halki baarish, garma-garam chai aur sirf tum.', category: 'Love', language: 'Hindi', emoji: '☕', moodGradient: ['#D97706', '#EC4899'] },
  { id: 'love_home', title: 'Feels Like Home', line: 'Home was never a place, it was always the person.', category: 'Love', language: 'English', emoji: '🏡', moodGradient: ['#EC4899', '#6366F1'] },

  // Comedy
  { id: 'com_monday', title: 'Aaj Se Pakka Diet', line: 'Monday se pakka gym aur diet shuru... bas aaj pizza last hai.', category: 'Comedy', language: 'Hindi', emoji: '🍕', moodGradient: ['#F59E0B', '#EC4899'] },
  { id: 'com_wallet', title: 'Wallet Empty Bro', line: 'Plan sab banate hain, bill aate hi network chala jaata hai.', category: 'Comedy', language: 'Hindi', emoji: '😂', moodGradient: ['#10B981', '#06B6D4'] },
  { id: 'com_sleep', title: 'Five More Minutes', line: 'My brain at 3 AM suddenly remembers every embarrassing moment.', category: 'Comedy', language: 'English', emoji: '🤣', moodGradient: ['#8B5CF6', '#3B82F6'] },
  { id: 'com_photo', title: 'Ek Aur Pic', line: 'Bhai ek achhi photo kheench de, profile lagani hai — pachaas click baad bhi same.', category: 'Comedy', language: 'Hindi', emoji: '📸', moodGradient: ['#F472B6', '#F59E0B'] },
  { id: 'com_reply', title: 'On My Way', line: 'When I say I am five minutes away, I am still looking for my socks.', category: 'Comedy', language: 'English', emoji: '🧦', moodGradient: ['#06B6D4', '#10B981'] },

  // Motivation
  { id: 'mot_sapne', title: 'Sapne Bade Rakho', line: 'Waqt lagta hai par jab apna daur aata hai, sab taali bajaate hain.', category: 'Motivation', language: 'Hindi', emoji: '🚀', moodGradient: ['#4F46E5', '#EC4899'] },
  { id: 'mot_daily', title: 'Ek Percent Better', line: 'Har din bas ek percent behtar bano, ek saal mein game badal jaayega.', category: 'Motivation', language: 'Hindi', emoji: '💪', moodGradient: ['#10B981', '#3B82F6'] },
  { id: 'mot_trust', title: 'Keep Building', line: 'Discipline builds the life that motivation only talks about.', category: 'Motivation', language: 'English', emoji: '🏆', moodGradient: ['#F59E0B', '#EF4444'] },
  { id: 'mot_zero', title: 'Start Now', line: 'One year from now, you will wish you had started today.', category: 'Motivation', language: 'English', emoji: '⏳', moodGradient: ['#6366F1', '#14B8A6'] },

  // Friendship
  { id: 'frd_yaari', title: 'Asli Yaari', line: 'Sache dost kam hote hain, par jo hote hain woh poori duniya ke barabar hote hain.', category: 'Friendship', language: 'Hindi', emoji: '🤝', moodGradient: ['#06B6D4', '#8B5CF6'] },
  { id: 'frd_gang', title: 'Tribe Forever', line: 'Same madness, new memories — best times always happen with the squad.', category: 'Friendship', language: 'English', emoji: '🎉', moodGradient: ['#EC4899', '#8B5CF6'] },
  { id: 'frd_call', title: 'Ek Call Door', line: 'Chahe mahino baat na ho, ek call pe wahi purani hasi shuru ho jaati hai.', category: 'Friendship', language: 'Hindi', emoji: '📞', moodGradient: ['#10B981', '#F59E0B'] },
  { id: 'frd_trip', title: 'Goa Plan Again', line: 'Goa plan cancelled for the tenth time, but chai tapri never fails.', category: 'Friendship', language: 'Hindi', emoji: '🛵', moodGradient: ['#F97316', '#8B5CF6'] },
  { id: 'frd_ride', title: 'Ride Or Die', line: 'Here is to the friends who turn ordinary days into stories.', category: 'Friendship', language: 'English', emoji: '🌟', moodGradient: ['#3B82F6', '#EC4899'] },
];

export function filterSoundEffects(query: string, category: SfxCategory): ReelSoundEffect[] {
  const q = query.trim().toLowerCase();
  return REEL_SOUND_EFFECTS.filter((s) => {
    if (category !== 'All' && s.category !== category) return false;
    if (!q) return true;
    return `${s.title} ${s.category} ${s.description}`.toLowerCase().includes(q);
  });
}

export function filterDialogues(query: string, category: DialogueCategory): ReelDialogueItem[] {
  const q = query.trim().toLowerCase();
  return REEL_DIALOGUES.filter((d) => {
    if (category !== 'All' && d.category !== category) return false;
    if (!q) return true;
    return `${d.title} ${d.line} ${d.category} ${d.language}`.toLowerCase().includes(q);
  });
}

function createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

export function triggerWebAudioSfx(ctx: AudioContext, sfxId: string): number {
  const now = ctx.currentTime;
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.35, now);
  master.connect(ctx.destination);

  const playTone = (
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    startOffset: number,
    dur: number,
    gainVal = 0.5
  ) => {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, now + startOffset);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + startOffset + dur);
    }
    g.gain.setValueAtTime(0.001, now + startOffset);
    g.gain.linearRampToValueAtTime(gainVal, now + startOffset + Math.min(0.02, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.001, now + startOffset + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(now + startOffset);
    osc.stop(now + startOffset + dur + 0.02);
  };

  const playNoise = (startOffset: number, dur: number, filterFreq: number, filterType: BiquadFilterType = 'bandpass', gainVal = 0.45) => {
    const src = ctx.createBufferSource();
    src.buffer = createNoiseBuffer(ctx, dur);
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, now + startOffset);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gainVal, now + startOffset);
    g.gain.exponentialRampToValueAtTime(0.001, now + startOffset + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(master);
    src.start(now + startOffset);
    src.stop(now + startOffset + dur + 0.02);
  };

  switch (sfxId) {
    case 'vine_boom':
    case 'bruh_drop':
      playTone('sine', sfxId === 'bruh_drop' ? 110 : 140, 32, 0, 1.35, 0.95);
      playTone('triangle', 75, 28, 0, 0.9, 0.35);
      return 1500;
    case 'airhorn':
      for (const offset of [0, 0.22, 0.44]) {
        playTone('sawtooth', 440, 435, offset, 0.19, 0.22);
        playTone('sawtooth', 554, 548, offset, 0.19, 0.22);
        playTone('sawtooth', 659, 650, offset, 0.19, 0.18);
      }
      playTone('sawtooth', 440, 420, 0.66, 0.65, 0.25);
      return 1450;
    case 'drumroll_hit':
      for (let i = 0; i < 6; i++) playNoise(i * 0.08, 0.07, 1800, 'highpass', 0.25);
      playTone('sine', 160, 65, 0.52, 0.25, 0.7);
      playNoise(0.82, 0.5, 4500, 'highpass', 0.35);
      return 1450;
    case 'sad_trombone':
      playTone('sawtooth', 392, 385, 0, 0.4, 0.28);
      playTone('sawtooth', 370, 362, 0.44, 0.4, 0.28);
      playTone('sawtooth', 349, 340, 0.88, 0.4, 0.28);
      playTone('sawtooth', 330, 290, 1.32, 0.9, 0.32);
      return 2350;
    case 'record_scratch':
      playTone('sawtooth', 900, 120, 0, 0.28, 0.4);
      playNoise(0, 0.25, 2200, 'bandpass', 0.35);
      return 600;
    case 'plot_twist':
      playTone('sawtooth', 220, 215, 0, 1.1, 0.25);
      playTone('sawtooth', 233, 228, 0, 1.1, 0.25);
      playTone('sine', 95, 40, 0, 1.0, 0.65);
      return 1300;
    case 'crowd_cheer':
      playNoise(0, 2.2, 1600, 'bandpass', 0.4);
      playTone('triangle', 523, 523, 0.1, 1.4, 0.15);
      playTone('triangle', 659, 659, 0.25, 1.4, 0.15);
      return 2350;
    case 'whoosh_fast':
      playNoise(0, 0.55, 800, 'bandpass', 0.6);
      playTone('sine', 300, 90, 0, 0.45, 0.2);
      return 700;
    case 'bass_drop':
    case 'sub_impact':
      playTone('sine', 240, 30, 0, 1.4, 0.95);
      playNoise(0, 0.25, 350, 'lowpass', 0.45);
      return 1600;
    case 'riser_sweep':
      playTone('sawtooth', 140, 1200, 0, 2.0, 0.25);
      playNoise(0, 2.0, 1800, 'highpass', 0.22);
      return 2150;
    case 'glitch_zap':
      for (let i = 0; i < 6; i++) playTone('square', 220 + (i % 3) * 340, 140 + i * 90, i * 0.06, 0.05, 0.28);
      return 550;
    case 'reverse_swell':
      playTone('triangle', 180, 740, 0, 1.4, 0.35);
      playNoise(0, 1.3, 1200, 'lowpass', 0.25);
      return 1550;
    case 'cinematic_hit':
      playTone('sine', 160, 28, 0, 1.8, 0.95);
      playNoise(0, 0.9, 650, 'lowpass', 0.4);
      return 1950;
    case 'camera_shutter':
      playNoise(0, 0.06, 3500, 'highpass', 0.6);
      playNoise(0.08, 0.08, 2200, 'bandpass', 0.45);
      return 350;
    case 'notif_ding':
      playTone('sine', 880, 880, 0, 0.35, 0.4);
      playTone('sine', 1320, 1320, 0.1, 0.55, 0.35);
      return 750;
    case 'cash_register':
      playTone('triangle', 1046, 1046, 0, 0.2, 0.4);
      playTone('sine', 1568, 1568, 0.12, 0.55, 0.4);
      playTone('sine', 2093, 2093, 0.16, 0.6, 0.25);
      return 900;
    case 'pop_bubble':
      playTone('sine', 260, 780, 0, 0.14, 0.55);
      return 300;
    case 'sparkle_chime':
      [1046, 1318, 1568, 2093, 2637].forEach((f, i) => playTone('sine', f, f, i * 0.08, 0.45, 0.25));
      return 1000;
    case 'typing_click':
      [0, 0.1, 0.19, 0.31, 0.4].forEach((t) => playNoise(t, 0.025, 2800, 'highpass', 0.35));
      return 600;
    case 'heartbeat':
      for (const base of [0, 0.85, 1.7]) {
        playTone('sine', 85, 42, base, 0.18, 0.8);
        playTone('sine', 75, 38, base + 0.22, 0.18, 0.6);
      }
      return 2300;
    case 'clock_tick':
      for (let i = 0; i < 6; i++) playNoise(i * 0.38, 0.03, 3000, 'bandpass', 0.4);
      return 2400;
    case 'thunder_clap':
      playNoise(0, 0.18, 2500, 'highpass', 0.65);
      playNoise(0.05, 2.2, 260, 'lowpass', 0.7);
      return 2350;
    case 'victory_fanfare':
      [523, 659, 784, 1046].forEach((f, i) => playTone('triangle', f, f, i * 0.14, 0.55, 0.32));
      return 1250;
    case 'warning_beep':
      playTone('square', 820, 820, 0, 0.18, 0.22);
      playTone('square', 820, 820, 0.28, 0.18, 0.22);
      return 650;
    case 'laser_pew':
      playTone('sawtooth', 1400, 140, 0, 0.24, 0.35);
      return 400;
    case 'vinyl_pop':
    default:
      playNoise(0, 1.2, 2400, 'highpass', 0.12);
      playTone('sine', 261, 261, 0.15, 0.9, 0.15);
      playTone('sine', 329, 329, 0.15, 0.9, 0.12);
      return 1250;
  }
}
