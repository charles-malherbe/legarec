/** The icons of the application: Tabler only, as on the web portal (packages/ui/src/icons.ts). One file each: nothing else is shipped. */
import IconAlertTriangle from '@tabler/icons-react-native/IconAlertTriangle';
import IconBell from '@tabler/icons-react-native/IconBell';
import IconBuilding from '@tabler/icons-react-native/IconBuilding';
import IconBuildingBank from '@tabler/icons-react-native/IconBuildingBank';
import IconCheck from '@tabler/icons-react-native/IconCheck';
import IconChevronRight from '@tabler/icons-react-native/IconChevronRight';
import IconCloudOff from '@tabler/icons-react-native/IconCloudOff';
import IconCurrencyEuro from '@tabler/icons-react-native/IconCurrencyEuro';
import IconExternalLink from '@tabler/icons-react-native/IconExternalLink';
import IconEye from '@tabler/icons-react-native/IconEye';
import IconEyeOff from '@tabler/icons-react-native/IconEyeOff';
import IconFileText from '@tabler/icons-react-native/IconFileText';
import IconGavel from '@tabler/icons-react-native/IconGavel';
import IconInbox from '@tabler/icons-react-native/IconInbox';
import IconLayoutDashboard from '@tabler/icons-react-native/IconLayoutDashboard';
import IconLock from '@tabler/icons-react-native/IconLock';
import IconLogout from '@tabler/icons-react-native/IconLogout';
import IconMail from '@tabler/icons-react-native/IconMail';
import IconMapPin from '@tabler/icons-react-native/IconMapPin';
import IconMenu2 from '@tabler/icons-react-native/IconMenu2';
import IconMessage from '@tabler/icons-react-native/IconMessage';
import IconPhone from '@tabler/icons-react-native/IconPhone';
import IconSearch from '@tabler/icons-react-native/IconSearch';
import IconUser from '@tabler/icons-react-native/IconUser';
import IconUsers from '@tabler/icons-react-native/IconUsers';
import IconX from '@tabler/icons-react-native/IconX';

export const ICONS = {
  alert: IconAlertTriangle,
  bank: IconBuildingBank,
  bell: IconBell,
  building: IconBuilding,
  check: IconCheck,
  close: IconX,
  euro: IconCurrencyEuro,
  external: IconExternalLink,
  eye: IconEye,
  eyeOff: IconEyeOff,
  file: IconFileText,
  home: IconLayoutDashboard,
  inbox: IconInbox,
  lock: IconLock,
  mail: IconMail,
  menu: IconMenu2,
  message: IconMessage,
  next: IconChevronRight,
  offline: IconCloudOff,
  phone: IconPhone,
  pin: IconMapPin,
  scale: IconGavel,
  search: IconSearch,
  signOut: IconLogout,
  user: IconUser,
  users: IconUsers,
};
export type IconName = keyof typeof ICONS;
