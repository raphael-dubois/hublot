/**
 * Où la personne reçoit ses alertes, en plus de la cloche : par e-mail et sur ses
 * téléphones. Chaque route renvoie tous les réglages.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  phoneLabel,
  rememberDevice,
  rememberedDevice,
  subscribePhone,
  unsubscribePhone,
} from '../lib/phone';
import { api } from './client';
import { queryKeys } from './keys';
import type { AlertSettings } from './types';

export function useAlertSettings() {
  return useQuery({
    queryKey: queryKeys.alertSettings,
    queryFn: ({ signal }) => api.get<AlertSettings>('/alerts', { signal }),
  });
}

/** Active ou coupe les e-mails. La première fois, un code part à l'adresse du compte. */
export function useSwitchEmail() {
  return useSettingsMutation((enabled: boolean) =>
    api.put<AlertSettings>('/alerts/email', { enabled }),
  );
}

export function useConfirmEmail() {
  return useSettingsMutation((code: string) =>
    api.post<AlertSettings>('/alerts/email/confirm', { code }),
  );
}

/** Inscrit ce téléphone. Il reçoit aussitôt une première notification. */
export function useAddPhone() {
  return useSettingsMutation(async (publicKey: string) => {
    const subscription = await subscribePhone(publicKey);
    const device = { ...subscription, label: phoneLabel() };
    const settings = await api.post<AlertSettings>('/alerts/devices', device);
    // Le dernier inscrit est toujours en fin de liste.
    rememberDevice(settings.push.devices.at(-1)?.id ?? null);
    return settings;
  });
}

/** Retire un appareil. Si c'est celui-ci, son navigateur oublie aussi l'inscription. */
export function useRemoveDevice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/alerts/devices/${id}`),
    onSuccess: async (_, id) => {
      if (id === rememberedDevice()) await unsubscribePhone();
      await queryClient.invalidateQueries({ queryKey: queryKeys.alertSettings });
    },
  });
}

function useSettingsMutation<Input>(mutationFn: (input: Input) => Promise<AlertSettings>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (settings) => queryClient.setQueryData(queryKeys.alertSettings, settings),
  });
}
