/** The icons of the application: Tabler only, as on the web portal (packages/ui/src/icons.ts). One file each: nothing else is shipped. */
import IconAdjustments from '@tabler/icons-react-native/IconAdjustments';
import IconAlertTriangle from '@tabler/icons-react-native/IconAlertTriangle';
import IconArchive from '@tabler/icons-react-native/IconArchive';
import IconArrowBackUp from '@tabler/icons-react-native/IconArrowBackUp';
import IconArrowLeft from '@tabler/icons-react-native/IconArrowLeft';
import IconBell from '@tabler/icons-react-native/IconBell';
import IconBook from '@tabler/icons-react-native/IconBook';
import IconBuilding from '@tabler/icons-react-native/IconBuilding';
import IconBuildingBank from '@tabler/icons-react-native/IconBuildingBank';
import IconCalendar from '@tabler/icons-react-native/IconCalendar';
import IconCamera from '@tabler/icons-react-native/IconCamera';
import IconChartBar from '@tabler/icons-react-native/IconChartBar';
import IconCheck from '@tabler/icons-react-native/IconCheck';
import IconChevronDown from '@tabler/icons-react-native/IconChevronDown';
import IconChevronLeft from '@tabler/icons-react-native/IconChevronLeft';
import IconChevronRight from '@tabler/icons-react-native/IconChevronRight';
import IconClock from '@tabler/icons-react-native/IconClock';
import IconCloudOff from '@tabler/icons-react-native/IconCloudOff';
import IconCurrencyEuro from '@tabler/icons-react-native/IconCurrencyEuro';
import IconDatabase from '@tabler/icons-react-native/IconDatabase';
import IconDeviceDesktop from '@tabler/icons-react-native/IconDeviceDesktop';
import IconDeviceMobile from '@tabler/icons-react-native/IconDeviceMobile';
import IconDotsVertical from '@tabler/icons-react-native/IconDotsVertical';
import IconDownload from '@tabler/icons-react-native/IconDownload';
import IconEdit from '@tabler/icons-react-native/IconEdit';
import IconExternalLink from '@tabler/icons-react-native/IconExternalLink';
import IconEye from '@tabler/icons-react-native/IconEye';
import IconEyeOff from '@tabler/icons-react-native/IconEyeOff';
import IconFileText from '@tabler/icons-react-native/IconFileText';
import IconFingerprint from '@tabler/icons-react-native/IconFingerprint';
import IconFolder from '@tabler/icons-react-native/IconFolder';
import IconGavel from '@tabler/icons-react-native/IconGavel';
import IconHelpCircle from '@tabler/icons-react-native/IconHelpCircle';
import IconInbox from '@tabler/icons-react-native/IconInbox';
import IconKey from '@tabler/icons-react-native/IconKey';
import IconLayoutDashboard from '@tabler/icons-react-native/IconLayoutDashboard';
import IconLink from '@tabler/icons-react-native/IconLink';
import IconList from '@tabler/icons-react-native/IconList';
import IconLock from '@tabler/icons-react-native/IconLock';
import IconLogout from '@tabler/icons-react-native/IconLogout';
import IconMail from '@tabler/icons-react-native/IconMail';
import IconMapPin from '@tabler/icons-react-native/IconMapPin';
import IconMenu2 from '@tabler/icons-react-native/IconMenu2';
import IconMessage from '@tabler/icons-react-native/IconMessage';
import IconMinus from '@tabler/icons-react-native/IconMinus';
import IconNote from '@tabler/icons-react-native/IconNote';
import IconPalette from '@tabler/icons-react-native/IconPalette';
import IconPhone from '@tabler/icons-react-native/IconPhone';
import IconPlayerPlay from '@tabler/icons-react-native/IconPlayerPlay';
import IconPlayerStop from '@tabler/icons-react-native/IconPlayerStop';
import IconPlug from '@tabler/icons-react-native/IconPlug';
import IconPlus from '@tabler/icons-react-native/IconPlus';
import IconRefresh from '@tabler/icons-react-native/IconRefresh';
import IconSearch from '@tabler/icons-react-native/IconSearch';
import IconSend from '@tabler/icons-react-native/IconSend';
import IconSettings from '@tabler/icons-react-native/IconSettings';
import IconShieldCheck from '@tabler/icons-react-native/IconShieldCheck';
import IconSparkles from '@tabler/icons-react-native/IconSparkles';
import IconTemplate from '@tabler/icons-react-native/IconTemplate';
import IconTrash from '@tabler/icons-react-native/IconTrash';
import IconUpload from '@tabler/icons-react-native/IconUpload';
import IconUser from '@tabler/icons-react-native/IconUser';
import IconUsers from '@tabler/icons-react-native/IconUsers';
import IconWallet from '@tabler/icons-react-native/IconWallet';
import IconX from '@tabler/icons-react-native/IconX';

export const ICONS = {
  alert: IconAlertTriangle,
  archive: IconArchive,
  back: IconArrowLeft,
  bank: IconBuildingBank,
  bell: IconBell,
  book: IconBook,
  building: IconBuilding,
  calendar: IconCalendar,
  camera: IconCamera,
  chart: IconChartBar,
  check: IconCheck,
  clock: IconClock,
  close: IconX,
  computer: IconDeviceDesktop,
  database: IconDatabase,
  down: IconChevronDown,
  download: IconDownload,
  edit: IconEdit,
  euro: IconCurrencyEuro,
  external: IconExternalLink,
  eye: IconEye,
  eyeOff: IconEyeOff,
  file: IconFileText,
  finger: IconFingerprint,
  folder: IconFolder,
  help: IconHelpCircle,
  home: IconLayoutDashboard,
  inbox: IconInbox,
  key: IconKey,
  link: IconLink,
  list: IconList,
  lock: IconLock,
  mail: IconMail,
  menu: IconMenu2,
  message: IconMessage,
  minus: IconMinus,
  mobile: IconDeviceMobile,
  more: IconDotsVertical,
  next: IconChevronRight,
  note: IconNote,
  offline: IconCloudOff,
  palette: IconPalette,
  phone: IconPhone,
  pin: IconMapPin,
  play: IconPlayerPlay,
  plug: IconPlug,
  plus: IconPlus,
  previous: IconChevronLeft,
  refresh: IconRefresh,
  reply: IconArrowBackUp,
  scale: IconGavel,
  search: IconSearch,
  send: IconSend,
  settings: IconSettings,
  shield: IconShieldCheck,
  signOut: IconLogout,
  sliders: IconAdjustments,
  sparkle: IconSparkles,
  stop: IconPlayerStop,
  template: IconTemplate,
  trash: IconTrash,
  upload: IconUpload,
  user: IconUser,
  users: IconUsers,
  wallet: IconWallet,
};
export type IconName = keyof typeof ICONS;
