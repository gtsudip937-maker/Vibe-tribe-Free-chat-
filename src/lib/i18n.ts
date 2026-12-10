export interface LanguageDefinition {
  code: string;
  name: string;
  nativeName: string;
  rtl?: boolean;
}

export const SUPPORTED_LANGUAGES: LanguageDefinition[] = [
  { code: 'en', name: 'English', nativeName: 'English' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी' },
  { code: 'bn', name: 'Bengali', nativeName: 'বাংলা' },
  { code: 'mr', name: 'Marathi', nativeName: 'मराठी' },
  { code: 'te', name: 'Telugu', nativeName: 'తెలుగు' },
  { code: 'ta', name: 'Tamil', nativeName: 'தமிழ்' },
  { code: 'gu', name: 'Gujarati', nativeName: 'ગુજરાતી' },
  { code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ' },
  { code: 'ml', name: 'Malayalam', nativeName: 'മലയാളം' },
  { code: 'pa', name: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ' },
  { code: 'or', name: 'Odia', nativeName: 'ଓଡ଼ିଆ' },
  { code: 'as', name: 'Assamese', nativeName: 'অসমীয়া' },
  { code: 'ur', name: 'Urdu', nativeName: 'اردو', rtl: true },
  { code: 'sa', name: 'Sanskrit', nativeName: 'संस्कृतम्' },
  { code: 'kok', name: 'Konkani', nativeName: 'कोंकणी' },
  { code: 'ne', name: 'Nepali', nativeName: 'नेपाली' },
  { code: 'ks', name: 'Kashmiri', nativeName: 'کٲشُر', rtl: true },
  { code: 'mni', name: 'Manipuri', nativeName: 'মৈতৈলোন্' },
  { code: 'doi', name: 'Dogri', nativeName: 'डोगरी' },
  { code: 'mai', name: 'Maithili', nativeName: 'मैथिली' },
  { code: 'sat', name: 'Santali', nativeName: 'ᱥᱟᱱᱛᱟᱲᱤ' },
  { code: 'brx', name: 'Bodo', nativeName: "बर'" },
];

export type TranslationKeys = {
  tagline: string;
  navHome: string;
  navReels: string;
  navExplore: string;
  navCamera: string;
  navChats: string;
  navProfile: string;
  welcomeBack: string;
  welcomeGuest: string;
  onlineNow: string;
  stories: string;
  newFriends: string;
  communities: string;
  interests: string;
  trendingPosts: string;
  recentActivity: string;
  explorePeople: string;
  createSnap: string;
  signIn: string;
  signOut: string;
  settings: string;
  languageLabel: string;
  premiumStore: string;
  ownerDashboard: string;
  notifications: string;
  sendMessage: string;
  addFriend: string;
  follow: string;
  following: string;
  block: string;
  report: string;
  saveToDevice: string;
  saveToCloud: string;
  changeDp: string;
  voiceCall: string;
  videoCall: string;
  unlockChatCall: string;
  unlockPremium: string;
  savedNotice: string;
};

const EN: TranslationKeys = {
  tagline: 'Your World, Your People.',
  navHome: 'Home',
  navReels: 'Reels',
  navExplore: 'Explore',
  navCamera: 'Camera',
  navChats: 'Chats',
  navProfile: 'Profile',
  welcomeBack: 'Welcome back',
  welcomeGuest: 'Welcome to VIBE TRIBE',
  onlineNow: 'online now',
  stories: 'Stories',
  newFriends: 'Suggested Creators',
  communities: 'Communities',
  interests: 'Interests',
  trendingPosts: 'Trending Posts',
  recentActivity: 'Recent Activity',
  explorePeople: 'Explore',
  createSnap: 'Create Snap',
  signIn: 'Sign In',
  signOut: 'Sign Out',
  settings: 'Settings',
  languageLabel: 'Language',
  premiumStore: 'Premium Store',
  ownerDashboard: 'Owner Admin',
  notifications: 'Notifications',
  sendMessage: 'Send Message',
  addFriend: 'Add Friend',
  follow: 'Follow',
  following: 'Following',
  block: 'Block',
  report: 'Report',
  saveToDevice: 'Save to Device',
  saveToCloud: 'Save to Cloud',
  changeDp: 'Change DP',
  voiceCall: 'Voice Call',
  videoCall: 'Video Call',
  unlockChatCall: 'Chat & Calls — Free',
  unlockPremium: 'Get Premium — From ₹19',
  savedNotice: 'Saved successfully to your device.',
};

const PARTIAL_TRANSLATIONS: Record<string, Partial<TranslationKeys>> = {
  hi: {
    tagline: 'आपकी दुनिया, आपके लोग।',
    navHome: 'होम',
    navReels: 'रील्स',
    navExplore: 'खोजें',
    navCamera: 'कैमरा',
    navChats: 'चैट',
    navProfile: 'प्रोफ़ाइल',
    welcomeBack: 'वापसी पर स्वागत है',
    welcomeGuest: 'VIBE TRIBE में आपका स्वागत है',
    onlineNow: 'ऑनलाइन',
    stories: 'स्टोरीज़',
    newFriends: 'सुझाए गए क्रिएटर्स',
    communities: 'समुदाय',
    interests: 'रुचियाँ',
    trendingPosts: 'ट्रेंडिंग पोस्ट्स',
    recentActivity: 'हाल की गतिविधि',
    explorePeople: 'लोगों को खोजें',
    createSnap: 'स्नैप बनाएँ',
    signIn: 'साइन इन करें',
    signOut: 'लॉग आउट',
    settings: 'सेटिंग्स',
    languageLabel: 'भाषा',
    premiumStore: 'प्रीमियम स्टोर',
    ownerDashboard: 'ओनर डैशबोर्ड',
    notifications: 'सूचनाएँ',
    sendMessage: 'संदेश भेजें',
    addFriend: 'दोस्त जोड़ें',
    follow: 'फ़ॉलो करें',
    following: 'फ़ॉलो किया',
    block: 'ब्लॉक करें',
    report: 'रिपोर्ट करें',
    saveToDevice: 'डिवाइस में सेव करें',
    saveToCloud: 'क्लाउड में सेव करें',
    changeDp: 'डीपी बदलें',
    voiceCall: 'वॉइस कॉल',
    videoCall: 'वीडियो कॉल',
    unlockChatCall: 'चैट और कॉल — मुफ़्त',
    unlockPremium: 'प्रीमियम सदस्यता — ₹19 से शुरू',
    savedNotice: 'फ़ाइल आपके डिवाइस पर सफलतापूर्वक सेव हो गई।',
  },
  bn: {
    tagline: 'আপনার জগৎ, আপনার মানুষ।',
    navHome: 'হোম',
    navReels: 'রিলস',
    navExplore: 'অন্বেষণ',
    navCamera: 'ক্যামেরা',
    navChats: 'চ্যাট',
    navProfile: 'প্রোফাইল',
    welcomeBack: 'স্বাগতম',
    welcomeGuest: 'VIBE TRIBE-এ স্বাগতম',
    onlineNow: 'অনলাইন',
    stories: 'স্টোরিজ',
    newFriends: 'সাজেস্টেড ক্রিয়েটরস',
    communities: 'কমিউনিটি',
    interests: 'আগ্রহ',
    trendingPosts: 'ট্রেন্ডিং পোস্ট',
    recentActivity: 'সাম্প্রতিক কার্যক্রম',
    explorePeople: 'মানুষ খুঁজুন',
    createSnap: 'স্ন্যাপ তৈরি করুন',
    signIn: 'সাইন ইন',
    signOut: 'লগ আউট',
    settings: 'সেটিংস',
    languageLabel: 'ভাষা',
    premiumStore: 'প্রিমিয়াম স্টোর',
    ownerDashboard: 'ওনার ড্যাশবোর্ড',
    notifications: 'বিজ্ঞপ্তি',
    sendMessage: 'বার্তা পাঠান',
    addFriend: 'বন্ধু যোগ করুন',
    follow: 'ফলো করুন',
    following: 'ফলো করছেন',
    block: 'ব্লক',
    report: 'রিপোর্ট',
    saveToDevice: 'ডিভাইসে সেভ করুন',
    saveToCloud: 'ক্লাউডে সেভ করুন',
    changeDp: 'ডিপি পরিবর্তন করুন',
    voiceCall: 'ভয়েস কল',
    videoCall: 'ভিডিও কল',
    unlockChatCall: 'চ্যাট ও কল — ফ্রি',
    unlockPremium: 'প্রিমিয়াম নিন — ₹19 থেকে',
    savedNotice: 'আপনার ডিভাইসে সফলভাবে সেভ হয়েছে।',
  },
  mr: {
    tagline: 'तुमचे जग, तुमची माणसे.',
    navHome: 'होम',
    navExplore: 'एक्सप्लोर',
    navCamera: 'कॅमेरा',
    navChats: 'चॅट्स',
    navProfile: 'प्रोफाइल',
    welcomeBack: 'पुन्हा स्वागत आहे',
    onlineNow: 'ऑनलाइन',
    stories: 'स्टोरीज',
    newFriends: 'नवीन मित्र',
    communities: 'समुदाय',
    trendingPosts: 'ट्रेंडिंग पोस्ट्स',
    createSnap: 'स्नॅप तयार करा',
    settings: 'सेटिंग्ज',
    languageLabel: 'भाषा',
    notifications: 'सूचना',
    changeDp: 'डीपी बदला',
    saveToDevice: 'डिव्हाइसवर सेव्ह करा',
  },
  te: {
    tagline: 'మీ ప్రపంచం, మీ ప్రజలు.',
    navHome: 'హోమ్',
    navExplore: 'అన్వేషించు',
    navCamera: 'కెమెరా',
    navChats: 'చాట్స్',
    navProfile: 'ప్రొఫైల్',
    welcomeBack: 'తిరిగి స్వాగతం',
    onlineNow: 'ఆన్‌లైన్',
    stories: 'స్టోరీస్',
    newFriends: 'కొత్త స్నేహితులు',
    communities: 'సంఘాలు',
    trendingPosts: 'ట్రెండింగ్ పోస్ట్‌లు',
    createSnap: 'స్నాప్ సృష్టించండి',
    settings: 'సెట్టింగ్‌లు',
    languageLabel: 'భాష',
    notifications: 'నోటిఫికేషన్లు',
  },
  ta: {
    tagline: 'உங்கள் உலகம், உங்கள் மக்கள்.',
    navHome: 'முகப்பு',
    navExplore: 'ஆராய்',
    navCamera: 'கேமரா',
    navChats: 'அரட்டை',
    navProfile: 'சுயவிவரம்',
    welcomeBack: 'மீண்டும் வருக',
    onlineNow: 'ஆன்லைன்',
    stories: 'கதைகள்',
    newFriends: 'புதிய நண்பர்கள்',
    communities: 'சமூகங்கள்',
    trendingPosts: 'பிரபல பதிவுகள்',
    createSnap: 'ஸ்னாப் உருவாக்கு',
    settings: 'அமைப்புகள்',
    languageLabel: 'மொழி',
    notifications: 'அறிவிப்புகள்',
  },
  gu: {
    tagline: 'તમારી દુનિયા, તમારા લોકો.',
    navHome: 'હોમ',
    navExplore: 'શોધો',
    navCamera: 'કેમેરા',
    navChats: 'ચેટ્સ',
    navProfile: 'પ્રોફાઇલ',
    welcomeBack: 'ફરી સ્વાગત છે',
    onlineNow: 'ઓનલાઈન',
    stories: 'સ્ટોરીઝ',
    newFriends: 'નવા મિત્રો',
    settings: 'સેટિંગ્સ',
    languageLabel: 'ભાષા',
  },
  kn: {
    tagline: 'ನಿಮ್ಮ ಪ್ರಪಂಚ, ನಿಮ್ಮ ಜನರು.',
    navHome: 'ಮುಖಪುಟ',
    navExplore: 'ಅನ್ವೇಷಿಸಿ',
    navCamera: 'ಕ್ಯಾಮೆರಾ',
    navChats: 'ಚಾಟ್‌ಗಳು',
    navProfile: 'ಪ್ರೊಫೈಲ್',
    welcomeBack: 'ಮತ್ತೆ ಸ್ವಾಗತ',
    onlineNow: 'ಆನ್‌ಲೈನ್',
    stories: 'ಸ್ಟೋರಿಗಳು',
    settings: 'ಸೆಟ್ಟಿಂಗ್‌ಗಳು',
    languageLabel: 'ಭಾಷೆ',
  },
  ml: {
    tagline: 'നിങ്ങളുടെ ലോകം, നിങ്ങളുടെ ആളുകൾ.',
    navHome: 'ഹോം',
    navExplore: 'കണ്ടെത്തുക',
    navCamera: 'ക്യാമറ',
    navChats: 'ചാറ്റുകൾ',
    navProfile: 'പ്രൊഫൈൽ',
    welcomeBack: 'തിരികെ സ്വാഗതം',
    onlineNow: 'ഓൺലൈൻ',
    stories: 'സ്റ്റോറികൾ',
    settings: 'ക്രമീകരണങ്ങൾ',
    languageLabel: 'ഭാഷ',
  },
  pa: {
    tagline: 'ਤੁਹਾਡੀ ਦੁਨੀਆ, ਤੁਹਾਡੇ ਲੋਕ।',
    navHome: 'ਹੋਮ',
    navExplore: 'ਖੋਜੋ',
    navCamera: 'ਕੈਮਰਾ',
    navChats: 'ਚੈਟਸ',
    navProfile: 'ਪ੍ਰੋਫਾਈਲ',
    welcomeBack: 'ਮੁੜ ਸਵਾਗਤ ਹੈ',
    onlineNow: 'ਆਨਲਾਈਨ',
    settings: 'ਸੈਟਿੰਗਾਂ',
    languageLabel: 'ਭਾਸ਼ਾ',
  },
  or: {
    tagline: 'ଆପଣଙ୍କ ଦୁନିଆ, ଆପଣଙ୍କ ଲୋକ।',
    navHome: 'ହୋମ୍',
    navExplore: 'ଅନ୍ୱେଷଣ',
    navCamera: 'କ୍ୟାମେରା',
    navChats: 'ଚାଟ୍',
    navProfile: 'ପ୍ରୋଫାଇଲ୍',
    settings: 'ସେଟିଂସ୍',
    languageLabel: 'ଭାଷା',
  },
  as: {
    tagline: 'আপোনাৰ পৃথিৱী, আপোনাৰ মানুহ।',
    navHome: 'হোম',
    navExplore: 'অন্বেষণ',
    navCamera: 'কেমেৰা',
    navChats: 'চেট',
    navProfile: "প্ৰ'ফাইল",
    settings: 'ছেটিংছ',
    languageLabel: 'ভাষা',
  },
  ur: {
    tagline: 'آپ کی دنیا، آپ کے لوگ۔',
    navHome: 'ہوم',
    navExplore: 'تلاش کریں',
    navCamera: 'کیمرہ',
    navChats: 'چیٹس',
    navProfile: 'پروفائل',
    welcomeBack: 'خوش آمدید',
    onlineNow: 'آن لائن',
    stories: 'اسٹوریز',
    newFriends: 'نئے دوست',
    settings: 'ترتیبات',
    languageLabel: 'زبان',
    notifications: 'اطلاعات',
  },
  sa: {
    tagline: 'भवतः लोकः, भवतः जनाः।',
    navHome: 'गृहम्',
    navExplore: 'अन्वेषणम्',
    navCamera: 'चित्रग्रहणम्',
    navChats: 'संवादः',
    navProfile: 'परिचयः',
    settings: 'विन्यासाः',
    languageLabel: 'भाषा',
  },
  kok: {
    tagline: 'तुमचें संवसार, तुमचीं मनशां.',
    navHome: 'घर',
    navExplore: 'सोदात',
    navCamera: 'कॅमेरा',
    navChats: 'गप्पा',
    navProfile: 'प्रोफायल',
    languageLabel: 'भास',
  },
  ne: {
    tagline: 'तपाईंको संसार, तपाईंका मान्छे।',
    navHome: 'होम',
    navExplore: 'खोज्नुहोस्',
    navCamera: 'क्यामेरा',
    navChats: 'च्याट',
    navProfile: 'प्रोफाइल',
    settings: 'सेटिङहरू',
    languageLabel: 'भाषा',
  },
  ks: {
    tagline: 'تُہُنٛد دُنیا، تُہُنٛد لُکھ۔',
    navHome: 'گَرٕ',
    navExplore: 'تَلاش',
    navCamera: 'کیمرہ',
    navChats: 'گپ شپ',
    navProfile: 'پروفائل',
    languageLabel: 'زَبان',
  },
  mni: {
    tagline: 'নখোয়গী মালেম, নখোয়গী মীওই।',
    navHome: 'হোম',
    navExplore: 'থীবা',
    navCamera: 'কেমেরা',
    navChats: 'ৱারী শাবা',
    navProfile: 'প্রোফাইল',
    languageLabel: 'লোন',
  },
  doi: {
    tagline: 'तुंदा संसार, तुंदे लोक।',
    navHome: 'घर',
    navExplore: 'लब्भो',
    navCamera: 'कैमरा',
    navChats: 'गल्लां',
    navProfile: 'प्रोफाइल',
    languageLabel: 'भाशा',
  },
  mai: {
    tagline: 'अहाँक संसार, अहाँक लोक।',
    navHome: 'होम',
    navExplore: 'खोजू',
    navCamera: 'कैमरा',
    navChats: 'गपशप',
    navProfile: 'प्रोफाइल',
    languageLabel: 'भाषा',
  },
  sat: {
    tagline: 'ᱟᱢᱟᱜ ᱫᱷᱟᱹᱨᱛᱤ, ᱟᱢᱟᱜ ᱦᱚᱲ᱾',
    navHome: 'ᱚᱲᱟᱜ',
    navExplore: 'ᱥᱮᱸᱫᱽᱨᱟ',
    navCamera: 'ᱠᱮᱢᱨᱟ',
    navChats: 'ᱜᱟᱞᱢᱟᱨᱟᱣ',
    navProfile: 'ᱯᱨᱚᱯᱷᱟᱭᱤᱞ',
    languageLabel: 'ᱯᱟᱹᱨᱥᱤ',
  },
  brx: {
    tagline: 'नोंथांनि मुलुग, नोंथांनि सुबुंफोर।',
    navHome: 'नखर',
    navExplore: 'नायगिर',
    navCamera: 'केमेरा',
    navChats: 'रायज्लायनाय',
    navProfile: 'प्रफाइल',
    languageLabel: 'राव',
  },
};

export function getTranslations(langCode: string): TranslationKeys {
  const overrides = PARTIAL_TRANSLATIONS[langCode] ?? {};
  return { ...EN, ...overrides };
}

export function isRtlLanguage(langCode: string): boolean {
  const lang = SUPPORTED_LANGUAGES.find((l) => l.code === langCode);
  return Boolean(lang?.rtl);
}
