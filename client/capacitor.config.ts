import type { CapacitorConfig } from '@capacitor/cli';

/** The app id can be changed until the first upload to a store, and never after it. */
export default {
    appId: 'com.mudistorepos.app',
    appName: 'মুদি POS',
    webDir: 'dist-app',
    backgroundColor: '#F6F7F4',
    zoomEnabled: false,
    android: { allowMixedContent: false },
    ios: { contentInset: 'never' },
    plugins: {
        SystemBars: { insetsHandling: 'native', initialViewportFitValueHint: 'cover', style: 'DARK' },
        PushNotifications: { presentationOptions: ['banner', 'sound'] },
        CapacitorSQLite: { iosDatabaseLocation: 'Library/CapacitorDatabase', iosIsEncryption: false, androidIsEncryption: false },
        BluetoothLe: { displayStrings: { scanning: 'খোঁজা হচ্ছে…', cancel: 'বাদ দিন', availableDevices: 'আশপাশের প্রিন্টার', noDeviceFound: 'কোনো প্রিন্টার পাওয়া যায়নি' } },
    },
} satisfies CapacitorConfig;
