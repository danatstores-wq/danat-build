import React, { useEffect, useState } from 'react';
import { Alert, Image, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { auth } from '../firebase';

type Lang = 'en' | 'ar' | 'fr';
type Campaign = {
  id: string;
  countryCode: string;
  advertiserName: string;
  mediaType: 'image';
  mediaUrl: string;
  destinationUrl: string;
  startsAt: string;
  endsAt: string;
  status: 'active' | 'paused';
  displayDurationSeconds: number;
  placement?: 'country' | 'home';
};

const WORKER = 'https://danat-build-media-worker.danatstores.workers.dev';
const APP_ID = 'danat-build';
const countries = [
  { code: 'LB', name: 'Lebanon' }, { code: 'AE', name: 'United Arab Emirates' },
  { code: 'SA', name: 'Saudi Arabia' }, { code: 'QA', name: 'Qatar' },
  { code: 'KW', name: 'Kuwait' }, { code: 'OM', name: 'Oman' },
  { code: 'BH', name: 'Bahrain' }, { code: 'EG', name: 'Egypt' },
  { code: 'IQ', name: 'Iraq' },
];
const MAX_BANNER_BYTES = 8 * 1024 * 1024;

export default function AdvertiserAdminScreen({ language, theme, onBack }: {
  language: Lang; theme: 'dark' | 'light'; onBack: () => void;
}) {
  const [items, setItems] = useState<Campaign[]>([]);
  const [countryCode, setCountryCode] = useState('KW');
  const [placement, setPlacement] = useState<'country' | 'home'>('country');
  const [advertiserName, setAdvertiserName] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [clickUrl, setClickUrl] = useState('');
  const [startsAt, setStartsAt] = useState(new Date().toISOString().slice(0, 10));
  const [endsAt, setEndsAt] = useState(new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(true);

  const t = (en: string, a: string, fr: string) => language === 'ar' ? a : language === 'fr' ? fr : en;
  const getToken = async () => {
    const user = auth.currentUser;
    if (!user || user.email?.trim().toLowerCase() !== 'danatstores@gmail.com') {
      throw new Error('Sign in with danatstores@gmail.com to manage sponsored ads.');
    }
    if (!user.emailVerified) {
      throw new Error('Verify the danatstores@gmail.com email address before managing sponsored ads.');
    }
    return user.getIdToken(true);
  };

  const request = async (path: string, init: RequestInit = {}) => {
    const response = await fetch(WORKER + path, init);
    const result = await response.json().catch(() => ({} as any));
    if (!response.ok) throw new Error(result.error || `Advertising service returned HTTP ${response.status}`);
    return result;
  };

  const load = async () => {
    setLoading(true);
    try {
      const token = await getToken();
      const result = await request(`/v1/${APP_ID}/admin/campaigns`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setItems(Array.isArray(result.campaigns) ? result.campaigns : []);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (Platform.OS === 'web') (globalThis as typeof globalThis & { alert?: (text: string) => void }).alert?.(message);
      else Alert.alert('Could not load campaigns', message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const field = (label: string, value: string, set: (v: string) => void, placeholder: string) => (
    <View style={{ marginTop: 10 }}>
      <Text style={{ color: '#E9B85D', fontWeight: '800', marginBottom: 5 }}>{label}</Text>
      <TextInput value={value} onChangeText={set} placeholder={placeholder} placeholderTextColor="#888"
        autoCapitalize="none" style={{ color: '#fff', backgroundColor: '#252b32', borderRadius: 9,
        borderWidth: 1, borderColor: '#655235', padding: 11 }} />
    </View>
  );

  const processBannerFile = async (file: Blob, mimeType: string, fileName = 'banner') => {
    try {
      if (file.size < 1 || file.size > MAX_BANNER_BYTES) {
        throw new Error(t('Choose an image smaller than 8 MB.', 'اختر صورة أصغر من 8 ميغابايت.', 'Choisissez une image de moins de 8 Mo.'));
      }
      if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(mimeType)) {
        throw new Error(t('Choose a JPG, PNG, WebP or GIF image.', 'اختر صورة JPG أو PNG أو WebP أو GIF.', 'Choisissez une image JPG, PNG, WebP ou GIF.'));
      }
      setUploading(true);
      const token = await getToken();
      const extension = mimeType === 'image/jpeg' ? 'jpg' : mimeType.split('/')[1];
      const safeName = fileName.replace(/[^A-Za-z0-9._-]/g, '-').slice(-48) || 'banner';
      const objectFolder = placement === 'home' ? 'WORLD' : countryCode;
      const objectKey = `ads/${objectFolder}/banner-${Date.now()}-${safeName}.${extension}`;
      const result = await request(`/v1/${APP_ID}/objects/${objectKey}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': mimeType },
        body: file,
      });
      setImageUrl(result.url);
      const message = t('Banner uploaded to shared R2 storage.', 'تم رفع الإعلان إلى مساحة R2 المشتركة.', 'Bannière téléversée dans le stockage R2 partagé.');
      if (Platform.OS === 'web') (globalThis as typeof globalThis & { alert?: (text: string) => void }).alert?.(message);
      else Alert.alert(t('Banner uploaded', 'تم رفع الإعلان', 'Bannière envoyée'), message);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (Platform.OS === 'web') (globalThis as typeof globalThis & { alert?: (text: string) => void }).alert?.(message);
      else Alert.alert(t('Upload failed', 'فشل رفع الصورة', 'Échec du téléversement'), message);
    } finally {
      setUploading(false);
    }
  };

  const uploadBanner = async () => {
    if (Platform.OS === 'web') {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/jpeg,image/png,image/webp,image/gif';
      input.style.display = 'none';
      input.onchange = () => {
        const file = input.files?.[0];
        input.remove();
        if (file) void processBannerFile(file, file.type || 'image/jpeg', file.name);
      };
      document.body.appendChild(input);
      input.click();
      return;
    }

    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [16, 9],
        quality: 0.85,
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      const response = await fetch(asset.uri);
      const blob = await response.blob();
      await processBannerFile(blob, asset.mimeType || 'image/jpeg', asset.fileName || 'banner');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const browserAlert = (globalThis as typeof globalThis & { alert?: (text: string) => void }).alert;
      if (typeof browserAlert === 'function') browserAlert(message);
      else Alert.alert('Upload failed', message);
    }
  };

  const saveManifest = async (updated: Campaign[]) => {
    const token = await getToken();
    await request(`/v1/${APP_ID}/admin/campaigns`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: 1, campaigns: updated }),
    });
    setItems(updated);
  };

  const save = async () => {
    const start = new Date(startsAt + 'T00:00:00');
    const end = new Date(endsAt + 'T23:59:59.999');
    const rawDestination = clickUrl.trim();
    let normalizedDestination = '';
    if (rawDestination) {
      try {
        const candidate = /^https?:\/\//i.test(rawDestination)
          ? rawDestination.replace(/^http:\/\//i, 'https://')
          : 'https://' + rawDestination;
        const parsed = new URL(candidate);
        if (parsed.protocol !== 'https:' || !parsed.hostname.includes('.')) throw new Error('invalid');
        normalizedDestination = parsed.toString();
      } catch {
        const message = t('Enter a valid website address, or leave the destination URL empty.',
          'أدخل عنوان موقع إلكتروني صحيحاً أو اترك رابط الوجهة فارغاً.',
          'Saisissez une adresse de site valide ou laissez le champ de destination vide.');
        if (Platform.OS === 'web') (globalThis as typeof globalThis & { alert?: (text: string) => void }).alert?.(message);
        else Alert.alert(t('Check destination URL', 'تحقق من رابط الوجهة', 'Vérifiez l’URL'), message);
        return;
      }
    }

    if (!advertiserName.trim() || !/^https:\/\//i.test(imageUrl.trim()) ||
        !Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) {
      const message = t('Enter the advertiser, uploaded banner, and valid dates. The destination URL is optional.',
        'أدخل اسم المعلن وصورة الإعلان وتواريخ صحيحة. رابط الوجهة اختياري.',
        'Saisissez l’annonceur, la bannière et des dates valides. L’URL de destination est facultative.');
      if (Platform.OS === 'web') (globalThis as typeof globalThis & { alert?: (text: string) => void }).alert?.(message);
      else Alert.alert(t('Check campaign details', 'تحقق من بيانات الحملة', 'Vérifiez les détails'), message);
      return;
    }

    const startIso = start.toISOString();
    const endIso = end.toISOString();
    const campaignCountry = placement === 'home' ? 'WORLD' : countryCode;
    const id = `danat-${campaignCountry}-${Date.now()}`;
    const campaign: Campaign = {
      id, countryCode: campaignCountry, placement, advertiserName: advertiserName.trim(), mediaType: 'image',
      mediaUrl: imageUrl.trim(), destinationUrl: normalizedDestination,
      startsAt: startIso, endsAt: endIso, status: 'active',
      displayDurationSeconds: 6,
    };

    setSaving(true);
    try {
      await saveManifest([...items, campaign]);
      setAdvertiserName('');
      setImageUrl('');
      setPlacement('country');
      setClickUrl('');
      await load();
      const message = t('Campaign created.', 'تم إنشاء الحملة.', 'Campagne créée.');
      if (Platform.OS === 'web') (globalThis as typeof globalThis & { alert?: (text: string) => void }).alert?.(message);
      else Alert.alert(message);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (Platform.OS === 'web') (globalThis as typeof globalThis & { alert?: (text: string) => void }).alert?.(message);
      else Alert.alert(t('Could not save', 'تعذر الحفظ', 'Échec de l’enregistrement'), message);
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (campaign: Campaign) => {
    setSaving(true);
    try {
      await saveManifest(items.map(item => item.id === campaign.id
        ? { ...item, status: item.status === 'active' ? 'paused' : 'active' }
        : item));
    } catch (error) {
      Alert.alert('Error', error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (campaign: Campaign) => {
    setSaving(true);
    try {
      const updated = items.filter(item => item.id !== campaign.id);
      await saveManifest(updated);
      const media = new URL(campaign.mediaUrl);
      const prefix = `/media/${APP_ID}/`;
      if (media.origin === WORKER && media.pathname.startsWith(prefix)) {
        const objectKey = decodeURIComponent(media.pathname.slice(prefix.length));
        const token = await getToken();
        await request(`/v1/${APP_ID}/objects/${objectKey}`, {
          method: 'DELETE', headers: { Authorization: `Bearer ${token}` },
        });
      }
    } catch (error) {
      Alert.alert('Delete failed', error instanceof Error ? error.message : String(error));
      await load();
    } finally {
      setSaving(false);
    }
  };

  const confirmRemove = (campaign: Campaign) => {
    const message = t('Delete this campaign and its R2 banner?', 'هل تريد حذف هذه الحملة وصورتها من R2؟', 'Supprimer cette campagne et sa bannière R2 ?');
    if (Platform.OS === 'web') {
      if (window.confirm(message)) void remove(campaign);
    } else {
      Alert.alert(t('Delete campaign?', 'حذف الحملة؟', 'Supprimer la campagne ?'), message, [
        { text: t('Cancel', 'إلغاء', 'Annuler'), style: 'cancel' },
        { text: t('Delete', 'حذف', 'Supprimer'), style: 'destructive', onPress: () => void remove(campaign) },
      ]);
    }
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 50 }}>
      <Pressable onPress={onBack}><Text style={{ color: '#E9B85D', fontSize: 16, marginBottom: 18 }}>‹ {t('Back', 'عودة', 'Retour')}</Text></Pressable>
      <Text style={{ color: '#E9B85D', fontSize: 22, fontWeight: '900' }}>{t('DIRECT ADVERTISERS', 'الإعلانات المباشرة', 'ANNONCEURS DIRECTS')}</Text>
      <Text style={{ color: '#ccc', marginTop: 7, lineHeight: 19 }}>{t('Manage country-targeted campaigns or a worldwide Home Ad. Banners are stored in the shared Danat R2 bucket.', 'أدر حملات الصور الإعلانية حسب الدولة. تُحفظ الصور في مساحة Danat R2 المشتركة.', 'Gérez les campagnes d’images sponsorisées par pays. Les bannières sont stockées dans le compartiment R2 partagé de Danat.')}</Text>

      <Text style={{ color: '#E9B85D', fontWeight: '900', marginTop: 20 }}>{t('TARGET COUNTRY', 'الدولة المستهدفة', 'PAYS CIBLE')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 8 }}>
        {countries.map(country => <Pressable key={country.code} onPress={() => {
          if (country.code !== countryCode || placement !== 'country') setImageUrl('');
          setPlacement('country');
          setCountryCode(country.code);
        }}
          style={{ padding: 10, borderRadius: 9, borderWidth: 1, borderColor: placement === 'country' && countryCode === country.code ? '#E9B85D' : '#555', backgroundColor: placement === 'country' && countryCode === country.code ? '#4a3920' : '#222831' }}>
          <Text style={{ color: '#fff', fontWeight: '800' }}>{country.name} ({country.code})</Text>
        </Pressable>)}
        <Pressable onPress={() => { if (placement !== 'home') setImageUrl(''); setPlacement('home'); }}
          style={{ padding: 10, borderRadius: 9, borderWidth: 2, borderColor: placement === 'home' ? '#E9B85D' : '#777', backgroundColor: placement === 'home' ? '#4a3920' : '#222831' }}>
          <Text style={{ color: '#fff', fontWeight: '900' }}>🌍 {t('HOME AD · WORLDWIDE', 'إعلان الصفحة الرئيسية · عالمي', 'PUBLICITÉ ACCUEIL · MONDIALE')}</Text>
        </Pressable>
      </View>
      {placement === 'home' && <Text style={{ color: '#7fd49b', fontWeight: '800', marginTop: 10 }}>{t('Worldwide placement selected — shown to users in every country.', 'تم اختيار العرض العالمي — يظهر للمستخدمين في جميع الدول.', 'Diffusion mondiale sélectionnée — visible dans tous les pays.')}</Text>}
      {field(t('Company name', 'اسم الشركة', 'Nom de l’entreprise'), advertiserName, setAdvertiserName, 'ABC Building Materials')}
      <Text style={{ color: '#E9B85D', fontWeight: '800', marginTop: 14, marginBottom: 7 }}>{t('BANNER IMAGE', 'صورة الإعلان', 'IMAGE DE LA BANNIÈRE')}</Text>
      <Pressable disabled={uploading} onPress={uploadBanner} style={{ backgroundColor: '#303943', borderColor: '#E9B85D', borderWidth: 1, borderRadius: 10, padding: 14, alignItems: 'center', opacity: uploading ? 0.6 : 1 }}>
        <Text style={{ color: '#fff', fontWeight: '900' }}>{uploading ? t('UPLOADING…', 'جارٍ الرفع…', 'TÉLÉVERSEMENT…') : t('UPLOAD BANNER TO R2', 'رفع الصورة إلى R2', 'TÉLÉVERSER VERS R2')}</Text>
      </Pressable>
      {imageUrl ? <Image source={{ uri: imageUrl }} resizeMode="contain" style={{ width: '100%', height: 300, marginTop: 10, borderRadius: 9, backgroundColor: '#252b32' }} /> : null}
      <Text style={{ color: '#aaa', fontSize: 12, marginTop: 6 }}>{t('JPG, PNG, WebP or GIF · maximum 8 MB · 16:9 recommended', 'JPG أو PNG أو WebP أو GIF · الحد الأقصى 8 ميغابايت · يفضل 16:9', 'JPG, PNG, WebP ou GIF · 8 Mo maximum · format 16:9 conseillé')}</Text>
      {field(t('Or paste an existing HTTPS banner URL', 'أو أدخل رابط صورة HTTPS', 'Ou collez une URL HTTPS existante'), imageUrl, setImageUrl, 'https://example.com/banner.jpg')}
      {field(t('Destination URL (optional)', 'رابط الوجهة (اختياري)', 'URL de destination (facultative)'), clickUrl, setClickUrl, 'https://company.com')}
      <Text style={{ color: '#aaa', fontSize: 12, marginTop: 8 }}>{t('Each campaign is displayed for 6 seconds. A destination URL is only used when a visitor taps the banner.', 'يُعرض كل إعلان لمدة 6 ثوانٍ. يُستخدم رابط الوجهة فقط عند الضغط على الصورة.', 'Chaque campagne s’affiche pendant 6 secondes. L’URL de destination est utilisée uniquement si le visiteur appuie sur la bannière.')}</Text>
      {field(t('Start date (YYYY-MM-DD)', 'تاريخ البداية', 'Date de début'), startsAt, setStartsAt, '2026-12-18')}
      {field(t('End date (YYYY-MM-DD)', 'تاريخ الانتهاء', 'Date de fin'), endsAt, setEndsAt, '2027-01-18')}
      <Pressable disabled={saving || uploading} onPress={save} style={{ backgroundColor: '#E9B85D', borderRadius: 10, padding: 14, alignItems: 'center', marginTop: 18, opacity: saving || uploading ? 0.6 : 1 }}>
        <Text style={{ color: '#17110A', fontWeight: '900' }}>{saving ? t('SAVING…', 'جارٍ الحفظ…', 'ENREGISTREMENT…') : t('CREATE CAMPAIGN', 'إنشاء الحملة', 'CRÉER LA CAMPAGNE')}</Text>
      </Pressable>

      <Text style={{ color: '#E9B85D', fontWeight: '900', marginTop: 26, marginBottom: 10 }}>{t('EXISTING CAMPAIGNS', 'الحملات الحالية', 'CAMPAGNES EXISTANTES')}</Text>
      {loading ? <Text style={{ color: '#aaa' }}>{t('Loading…', 'جارٍ التحميل…', 'Chargement…')}</Text> :
        items.length === 0 ? <Text style={{ color: '#aaa' }}>{t('No campaigns yet.', 'لا توجد حملات بعد.', 'Aucune campagne pour le moment.')}</Text> :
        items.filter(item => placement === 'home' ? (item.placement === 'home' || item.countryCode === 'WORLD') : item.countryCode === countryCode && item.countryCode !== 'WORLD').map(item => (
          <View key={item.id} style={{ backgroundColor: '#1b2229', borderColor: '#655235', borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 9 }}>
            <Text style={{ color: '#fff', fontWeight: '900' }}>{item.advertiserName} · {((item.placement === 'home' || item.countryCode === 'WORLD') ? 'HOME AD · WORLDWIDE' : item.countryCode)}</Text>
            <Text style={{ color: '#bbb', marginTop: 4 }}>{new Date(item.startsAt).toLocaleDateString()} – {new Date(item.endsAt).toLocaleDateString()} · {item.displayDurationSeconds}s</Text>
            <Text style={{ color: item.status === 'active' ? '#7fd49b' : '#e2a66b', marginTop: 4 }}>{item.status.toUpperCase()}</Text>
            <View style={{ flexDirection: 'row', gap: 18, marginTop: 10 }}>
              <Pressable disabled={saving} onPress={() => void toggle(item)}><Text style={{ color: '#E9B85D', fontWeight: '800' }}>{item.status === 'active' ? t('PAUSE', 'إيقاف', 'PAUSE') : t('ACTIVATE', 'تفعيل', 'ACTIVER')}</Text></Pressable>
              <Pressable disabled={saving} onPress={() => confirmRemove(item)}><Text style={{ color: '#ff8c82', fontWeight: '800' }}>{t('DELETE', 'حذف', 'SUPPRIMER')}</Text></Pressable>
            </View>
          </View>
        ))}
    </ScrollView>
  );
}
