import type { UILanguage } from '../types/mirai';

export interface UIStrings {
  taglineHeader: string;
  mainSlogan: string;
  secondarySlogan: string;
  welcomeGreeting: string;
  welcomeBody: string;
  welcomeQuestion: string;
  newChat: string;
  searchPlaceholder: string;
  allChats: string;
  savedChats: string;
  exploreModes: string;
  settings: string;
  helpSupport: string;
  signIn: string;
  signOut: string;
  guestAccount: string;
  guestHint: string;
  inputPlaceholder: string;
  send: string;
  stop: string;
  clearInput: string;
  attachFile: string;
  uploadImage: string;
  voiceInput: string;
  stopVoice: string;
  noConversations: string;
  noSavedConversations: string;
}

const EN_STRINGS: UIStrings = {
  taglineHeader: 'Your personal intelligent assistant.',
  mainSlogan: 'Your Intelligence. Your Future.',
  secondarySlogan: 'Think Smarter. Create More. Go Beyond.',
  welcomeGreeting: "Hello! I'm MIR.AI.",
  welcomeBody:
    'Your intelligent assistant, ready to help you learn, create, explore, and solve problems.',
  welcomeQuestion: 'What would you like to do today?',
  newChat: 'New Chat',
  searchPlaceholder: 'Search conversations...',
  allChats: 'History',
  savedChats: 'Saved',
  exploreModes: 'AI Modes',
  settings: 'Settings',
  helpSupport: 'Help & Support',
  signIn: 'Sign In',
  signOut: 'Sign Out',
  guestAccount: 'Guest Session',
  guestHint: 'Sign in to save history',
  inputPlaceholder: 'Ask MIR.AI anything — in English, Russian, Tajik, or attach files...',
  send: 'Send',
  stop: 'Stop',
  clearInput: 'Clear',
  attachFile: 'Attach Document',
  uploadImage: 'Upload Image',
  voiceInput: 'Voice Input',
  stopVoice: 'Stop Listening',
  noConversations: 'No conversations yet. Start a new chat to begin.',
  noSavedConversations: 'No saved conversations yet. Bookmark any chat to keep it here.',
};

const RU_STRINGS: UIStrings = {
  taglineHeader: 'Ваш персональный интеллектуальный ассистент.',
  mainSlogan: 'Ваш интеллект. Ваше будущее.',
  secondarySlogan: 'Думайте умнее. Создавайте больше. Выходите за пределы.',
  welcomeGreeting: 'Здравствуйте! Я MIR.AI.',
  welcomeBody:
    'Ваш интеллектуальный ассистент, готовый помочь вам учиться, создавать, исследовать и решать задачи.',
  welcomeQuestion: 'Чем вы хотели бы заняться сегодня?',
  newChat: 'Новый чат',
  searchPlaceholder: 'Поиск по диалогам...',
  allChats: 'История',
  savedChats: 'Сохранённые',
  exploreModes: 'Режимы ИИ',
  settings: 'Настройки',
  helpSupport: 'Помощь и поддержка',
  signIn: 'Войти',
  signOut: 'Выйти',
  guestAccount: 'Гостевой режим',
  guestHint: 'Войдите для сохранения истории',
  inputPlaceholder: 'Спросите MIR.AI о чём угодно или прикрепите файл...',
  send: 'Отправить',
  stop: 'Стоп',
  clearInput: 'Очистить',
  attachFile: 'Прикрепить документ',
  uploadImage: 'Загрузить изображение',
  voiceInput: 'Голосовой ввод',
  stopVoice: 'Остановить запись',
  noConversations: 'Диалогов пока нет. Начните новый чат.',
  noSavedConversations: 'Нет сохранённых диалогов. Добавьте важный чат в закладки.',
};

const TG_STRINGS: UIStrings = {
  taglineHeader: 'Ёвари зеҳнии шахсии шумо.',
  mainSlogan: 'Зеҳни шумо. Ояндаи шумо.',
  secondarySlogan: 'Оқилонатар фикр кунед. Бештар эҷод кунед. Фаротар равед.',
  welcomeGreeting: 'Салом! Ман MIR.AI ҳастам.',
  welcomeBody:
    'Ёвари зеҳнии шумо, ки омода аст дар омӯзиш, эҷод, таҳқиқ ва ҳалли масъалаҳо ба шумо кумак кунад.',
  welcomeQuestion: 'Имрӯз чӣ кор кардан мехоҳед?',
  newChat: 'Суҳбати нав',
  searchPlaceholder: 'Ҷустуҷӯи суҳбатҳо...',
  allChats: 'Таърих',
  savedChats: 'Захирашуда',
  exploreModes: 'Ҳолатҳои ИИ',
  settings: 'Танзимот',
  helpSupport: 'Кумак ва дастгирӣ',
  signIn: 'Ворид шудан',
  signOut: 'Баромадан',
  guestAccount: 'Ҳолати меҳмон',
  guestHint: 'Барои захираи таърих ворид шавед',
  inputPlaceholder: 'Аз MIR.AI бипурсед ё файл замима кунед...',
  send: 'Фиристодан',
  stop: 'Боздоштан',
  clearInput: 'Тоза кардан',
  attachFile: 'Замимаи ҳуҷҷат',
  uploadImage: 'Боркунии расм',
  voiceInput: 'Вуруди овозӣ',
  stopVoice: 'Қатъи сабт',
  noConversations: 'Ҳоло суҳбате нест. Суҳбати навро оғоз кунед.',
  noSavedConversations: 'Суҳбати захирашуда нест. Суҳбати лозимаро нишонагузорӣ кунед.',
};

export function getUIStrings(language: UILanguage): UIStrings {
  switch (language) {
    case 'ru':
      return RU_STRINGS;
    case 'tg':
      return TG_STRINGS;
    case 'en':
    case 'auto':
    default:
      return EN_STRINGS;
  }
}
