import React, { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  ActivityIndicator,
  Alert,
  TextInput,
} from 'react-native';
import { doc, getDoc } from 'firebase/firestore';
import { EmailAuthProvider, reauthenticateWithCredential } from 'firebase/auth';
import { auth } from '../firebase';
import { db } from '../firestore';
import { getThemedStyles } from '../theme';

type Props = {
  language: 'en' | 'ar' | 'fr';
  mode: 'professional' | 'homeowner';
  onSignOut: () => void | Promise<void>;
  theme: 'dark' | 'light';
};

const GOLD = '#E9B85D';
const ACCOUNT_DELETION_WORKER = 'https://danat-build-account-deletion-worker.danatstores.workers.dev';

export default function ProfileScreen({
  language,
  theme,
  mode,
  onSignOut,
}: Props) {
  const ui = getThemedStyles(styles, theme);
  const [profile, setProfile] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showDeletePrompt, setShowDeletePrompt] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);

  const t = (en: string, ar: string, fr: string) =>
    language === 'ar' ? ar : language === 'fr' ? fr : en;

  useEffect(() => {
    const loadProfile = async () => {
      try {
        const user = auth.currentUser;

        if (!user) {
          setError(t(
            'No signed-in user found.',
            'لا يوجد مستخدم مسجل الدخول.',
            'Aucun utilisateur connecté.'
          ));
          return;
        }

        const snapshot = await getDoc(doc(db, 'users', user.uid));

        if (snapshot.exists()) {
          setProfile(snapshot.data());
        } else {
          setError(t(
            'Profile not found.',
            'لم يتم العثور على الملف الشخصي.',
            'Profil introuvable.'
          ));
        }
      } catch (e: any) {
        console.error('Profile loading error:', e);
        setError(e?.message || 'Could not load profile.');
      } finally {
        setLoading(false);
      }
    };

    loadProfile();
  }, []);

  const confirmDeleteAccount = () => {
    Alert.alert(
      t('Delete your account permanently?', 'حذف حسابك نهائياً؟', 'Supprimer définitivement votre compte ?'),
      t(
        'This permanently deletes your Danat Build sign-in account and profile. Your saved projects on this device will also be removed. This cannot be undone.',
        'سيؤدي ذلك إلى حذف حساب Danat Build وملفك الشخصي نهائياً، كما ستُحذف المشاريع المحفوظة على هذا الجهاز. لا يمكن التراجع عن ذلك.',
        'Cette action supprime définitivement votre compte Danat Build et votre profil. Les projets enregistrés sur cet appareil seront également supprimés. Cette action est irréversible.'
      ),
      [
        { text: t('Cancel', 'إلغاء', 'Annuler'), style: 'cancel' },
        { text: t('Continue', 'متابعة', 'Continuer'), style: 'destructive', onPress: () => { setDeleteError(''); setDeletePassword(''); setShowDeletePrompt(true); } },
      ]
    );
  };

  const deleteAccount = async () => {
    const user = auth.currentUser;
    if (!user || !user.email) {
      setDeleteError(t('Please sign in again.', 'يرجى تسجيل الدخول مجدداً.', 'Veuillez vous reconnecter.'));
      return;
    }
    if (!deletePassword) {
      setDeleteError(t('Enter your password to confirm.', 'أدخل كلمة المرور للتأكيد.', 'Saisissez votre mot de passe pour confirmer.'));
      return;
    }
    setDeleting(true);
    setDeleteError('');
    try {
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, deletePassword));
      const token = await user.getIdToken(true);
      const response = await fetch(ACCOUNT_DELETION_WORKER + '/v1/danat-build/account/delete', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.success !== true) {
        throw new Error(result.error || t('Account deletion failed. Please try again.', 'تعذر حذف الحساب. حاول مرة أخرى.', 'La suppression du compte a échoué. Réessayez.'));
      }
      try {
        await AsyncStorage.removeItem('danatBuildProjects:' + user.uid);
        await AsyncStorage.removeItem('danatBuildRememberMe');
      } catch (storageError) {
        console.warn('Account was deleted, but local project cleanup reported an error:', storageError);
      }
      setShowDeletePrompt(false);
      await onSignOut();
    } catch (e: any) {
      console.error('Danat Build account deletion failed:', e?.message || e);
      const message = e?.code === 'auth/wrong-password' || e?.code === 'auth/invalid-credential'
        ? t('The password is incorrect. Please try again.', 'كلمة المرور غير صحيحة. حاول مجدداً.', 'Mot de passe incorrect. Réessayez.')
        : e?.message || t('Account deletion failed. Please try again.', 'تعذر حذف الحساب. حاول مرة أخرى.', 'La suppression du compte a échoué. Réessayez.');
      setDeleteError(message);
    } finally {
      setDeleting(false);
    }
  };

  const createdAt = profile?.createdAt?.toDate
    ? profile.createdAt.toDate().toLocaleDateString()
    : t('Not available', 'غير متوفر', 'Non disponible');

  return (
    <View style={ui.container}>
      <Text style={ui.brand}>DANAT BUILD</Text>

      <Text style={ui.heading}>
        {t('My Profile', 'ملفي الشخصي', 'Mon profil')}
      </Text>

      {loading ? (
        <ActivityIndicator color={GOLD} size="large" />
      ) : error ? (
        <Text style={ui.error}>{error}</Text>
      ) : (
        <>
          <View style={ui.avatar}>
            <Text style={ui.avatarText}>
              {(profile?.email || 'U').charAt(0).toUpperCase()}
            </Text>
          </View>

          <Text style={ui.email}>{profile?.email}</Text>

          <View style={ui.card}>
            <Text style={ui.label}>
              {t('WORK MODE', 'وضع العمل', 'MODE DE TRAVAIL')}
            </Text>
            <Text style={ui.value}>
              {mode === 'professional'
                ? t('Professional', 'محترف', 'Professionnel')
                : t('Homeowner', 'صاحب منزل', 'Propriétaire')}
            </Text>

            <View style={ui.divider} />

            <Text style={ui.label}>
              {t('USER ID', 'رقم المستخدم', 'IDENTIFIANT')}
            </Text>
            <Text selectable style={ui.smallValue}>
              {auth.currentUser?.uid}
            </Text>

            <View style={ui.divider} />

            <Text style={ui.label}>
              {t('REGISTRATION DATE', 'تاريخ التسجيل', 'DATE D’INSCRIPTION')}
            </Text>
            <Text style={ui.value}>{createdAt}</Text>
          </View>

        </>
      )}

      <Pressable style={ui.signOut} onPress={onSignOut}>
        <Text style={ui.signOutText}>
          {t('SIGN OUT', 'تسجيل الخروج', 'SE DÉCONNECTER')}
        </Text>
      </Pressable>

      {showDeletePrompt ? (
        <View style={ui.deletePanel}>
          <Text style={ui.deleteHeading}>{t('Confirm account deletion', 'تأكيد حذف الحساب', 'Confirmer la suppression du compte')}</Text>
          <Text style={ui.deleteHint}>{t('Enter your account password to verify your identity.', 'أدخل كلمة مرور حسابك للتحقق من هويتك.', 'Saisissez le mot de passe de votre compte pour vérifier votre identité.')}</Text>
          <TextInput
            value={deletePassword}
            onChangeText={setDeletePassword}
            placeholder={t('Account password', 'كلمة مرور الحساب', 'Mot de passe du compte')}
            placeholderTextColor="#888"
            secureTextEntry
            autoCapitalize="none"
            editable={!deleting}
            style={ui.deleteInput}
          />
          {!!deleteError && <Text style={ui.error}>{deleteError}</Text>}
          <Pressable style={[ui.deleteButton, deleting && { opacity: 0.55 }]} onPress={deleteAccount} disabled={deleting}>
            {deleting ? <ActivityIndicator color="#fff" /> : <Text style={ui.deleteButtonText}>{t('DELETE MY ACCOUNT', 'احذف حسابي', 'SUPPRIMER MON COMPTE')}</Text>}
          </Pressable>
          <Pressable onPress={() => { setShowDeletePrompt(false); setDeletePassword(''); setDeleteError(''); }} disabled={deleting}>
            <Text style={ui.cancelDelete}>{t('Cancel', 'إلغاء', 'Annuler')}</Text>
          </Pressable>
        </View>
      ) : (
        <Pressable style={ui.deleteAccount} onPress={confirmDeleteAccount}>
          <Text style={ui.deleteAccountText}>{t('DELETE ACCOUNT', 'حذف الحساب', 'SUPPRIMER LE COMPTE')}</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#080B0E',
    padding: 22,
    alignItems: 'center',
  },
  brand: {
    color: GOLD,
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 3,
    marginTop: 12,
  },
  heading: {
    color: '#fff',
    fontSize: 25,
    fontWeight: '800',
    marginTop: 20,
    marginBottom: 25,
  },
  avatar: {
    width: 82,
    height: 82,
    borderRadius: 41,
    backgroundColor: '#292319',
    borderWidth: 2,
    borderColor: GOLD,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: GOLD,
    fontSize: 34,
    fontWeight: '900',
  },
  email: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
    marginTop: 15,
    marginBottom: 25,
  },
  card: {
    width: '100%',
    backgroundColor: '#191e24',
    borderWidth: 1,
    borderColor: '#66553a',
    borderRadius: 16,
    padding: 18,
  },
  label: {
    color: GOLD,
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 1,
  },
  value: {
    color: '#fff',
    fontSize: 15,
    marginTop: 7,
  },
  smallValue: {
    color: '#ddd',
    fontSize: 11,
    marginTop: 7,
  },
  divider: {
    height: 1,
    backgroundColor: '#39352d',
    marginVertical: 16,
  },
  error: {
    color: '#ff7777',
    textAlign: 'center',
  },
  signOut: {
    width: '100%',
    backgroundColor: '#292019',
    borderWidth: 1,
    borderColor: GOLD,
    borderRadius: 12,
    padding: 15,
    alignItems: 'center',
    marginTop: 25,
  },
  signOutText: {
    color: GOLD,
    fontWeight: '900',
    fontSize: 13,
  },
  deleteAccount: { width: '100%', borderWidth: 1, borderColor: '#9a4545', borderRadius: 12, padding: 14, alignItems: 'center', marginTop: 12, backgroundColor: '#241516' },
  deleteAccountText: { color: '#ff9b9b', fontWeight: '900', fontSize: 12 },
  deletePanel: { width: '100%', marginTop: 14, padding: 15, borderRadius: 12, backgroundColor: '#211719', borderWidth: 1, borderColor: '#9a4545', gap: 10 },
  deleteHeading: { color: '#ffb0b0', fontSize: 14, fontWeight: '900', textAlign: 'center' },
  deleteHint: { color: '#ddd', fontSize: 11, lineHeight: 17, textAlign: 'center' },
  deleteInput: { color: '#fff', backgroundColor: '#111519', borderWidth: 1, borderColor: '#665050', borderRadius: 8, padding: 12 },
  deleteButton: { backgroundColor: '#8e3030', borderRadius: 9, padding: 13, alignItems: 'center' },
  deleteButtonText: { color: '#fff', fontSize: 12, fontWeight: '900' },
  cancelDelete: { color: '#ddd', textAlign: 'center', padding: 8, fontSize: 12 },

});
