import {
  clientAccountSchema,
  type ClientInvoiceInput,
  consoleBannerSchema,
  type BannerInput,
  mailingAudienceSchema,
  mailingDetailSchema,
  mailingSchema,
  type MailingInput,
  consoleAuditEntrySchema,
  consoleClientDetailSchema,
  consoleClientSchema,
  consoleSessionSchema,
  consoleStaffMemberSchema,
  consoleSupportTicketDetailSchema,
  consoleSupportTicketSchema,
  consoleUsageSchema,
  presignedPostSchema,
  type ClientContactInput,
  type ClientContractInput,
  type ConsoleClientCreate,
  type ConsoleSupportReply,
  type ConsoleSupportUpdate,
  type SupportUploadRequest,
  type Licence,
} from '@obsio/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { ApiError, request } from '../api.js';

export const consoleApi = {
  session: () => request(consoleSessionSchema, 'GET', '/api/console/session'),
  resetTwoFactor: (id: string, email: string) =>
    request(
      z.object({ name: z.string() }),
      'POST',
      `/api/console/clients/${id}/double-authentification`,
      { email },
    ),
  clients: () => request(z.array(consoleClientSchema), 'GET', '/api/console/clients'),
  audit: () => request(z.array(consoleAuditEntrySchema), 'GET', '/api/console/audit'),
  client: (id: string) => request(consoleClientDetailSchema, 'GET', `/api/console/clients/${id}`),
  usage: (days: number) => request(consoleUsageSchema, 'GET', `/api/console/usage?days=${days}`),
  createClient: (body: ConsoleClientCreate) =>
    request(z.object({ id: z.uuid() }), 'POST', '/api/console/clients', body),
  saveLicence: (id: string, licence: Licence) =>
    request(z.null(), 'PUT', `/api/console/clients/${id}/licence`, licence),
  support: (q = '') =>
    request(
      z.array(consoleSupportTicketSchema),
      'GET',
      `/api/console/support${q ? `?${new URLSearchParams({ q })}` : ''}`,
    ),
  staff: () => request(z.array(consoleStaffMemberSchema), 'GET', '/api/console/staff'),
  supportUpload: (organisationId: string, input: SupportUploadRequest) =>
    request(presignedPostSchema, 'POST', `/api/console/support/${organisationId}/uploads`, input),
  supportTicket: (organisationId: string, id: string) =>
    request(
      consoleSupportTicketDetailSchema,
      'GET',
      `/api/console/support/${organisationId}/${id}`,
    ),
  replySupportTicket: (organisationId: string, id: string, body: ConsoleSupportReply) =>
    request(
      consoleSupportTicketDetailSchema,
      'POST',
      `/api/console/support/${organisationId}/${id}/messages`,
      body,
    ),
  account: (id: string) => request(clientAccountSchema, 'GET', `/api/console/clients/${id}/compte`),
  addContact: (id: string, body: ClientContactInput) =>
    request(clientAccountSchema, 'POST', `/api/console/clients/${id}/interlocuteurs`, body),
  saveContact: (id: string, contactId: string, body: ClientContactInput) =>
    request(
      clientAccountSchema,
      'PUT',
      `/api/console/clients/${id}/interlocuteurs/${contactId}`,
      body,
    ),
  removeContact: (id: string, contactId: string) =>
    request(
      clientAccountSchema,
      'DELETE',
      `/api/console/clients/${id}/interlocuteurs/${contactId}`,
    ),
  orderFormUpload: (id: string, size: number) =>
    request(presignedPostSchema, 'POST', `/api/console/clients/${id}/contrats/envois`, { size }),
  addContract: (id: string, body: ClientContractInput) =>
    request(clientAccountSchema, 'POST', `/api/console/clients/${id}/contrats`, body),
  saveContract: (id: string, contractId: string, body: ClientContractInput) =>
    request(clientAccountSchema, 'PUT', `/api/console/clients/${id}/contrats/${contractId}`, body),
  banners: () => request(z.array(consoleBannerSchema), 'GET', '/api/console/bandeaux'),
  addBanner: (body: BannerInput) =>
    request(consoleBannerSchema, 'POST', '/api/console/bandeaux', body),
  withdrawBanner: (id: string) =>
    request(consoleBannerSchema, 'POST', `/api/console/bandeaux/${id}/retrait`),
  mailings: () => request(z.array(mailingSchema), 'GET', '/api/console/emails'),
  mailing: (id: string) => request(mailingDetailSchema, 'GET', `/api/console/emails/${id}`),
  mailingAudience: (organisationIds: string[] | null) =>
    request(mailingAudienceSchema, 'POST', '/api/console/emails/destinataires', {
      organisationIds,
    }),
  trialMailing: (body: MailingInput) =>
    request(z.null(), 'POST', '/api/console/emails/essai', body),
  sendMailing: (body: MailingInput) => request(mailingSchema, 'POST', '/api/console/emails', body),
  addInvoice: (id: string, body: ClientInvoiceInput) =>
    request(clientAccountSchema, 'POST', `/api/console/clients/${id}/factures`, body),
  saveInvoice: (id: string, invoiceId: string, body: ClientInvoiceInput) =>
    request(clientAccountSchema, 'PUT', `/api/console/clients/${id}/factures/${invoiceId}`, body),
  addNote: (id: string, body: string) =>
    request(clientAccountSchema, 'POST', `/api/console/clients/${id}/notes`, { body }),
  updateSupportTicket: (organisationId: string, id: string, body: ConsoleSupportUpdate) =>
    request(
      consoleSupportTicketDetailSchema,
      'PATCH',
      `/api/console/support/${organisationId}/${id}`,
      body,
    ),
};

export const consoleKeys = {
  session: ['console', 'session'] as const,
  clients: ['console', 'clients'] as const,
  audit: ['console', 'audit'] as const,
  usage: (days: number) => ['console', 'usage', String(days)] as const,
  client: (id: string) => ['console', 'client', id] as const,
  account: (id: string) => ['console', 'compte', id] as const,
  mailings: ['console', 'emails'] as const,
  banners: ['console', 'bandeaux'] as const,
  mailing: (id: string) => ['console', 'emails', id] as const,
  support: ['console', 'support'] as const,
  supportSearch: (q: string) => ['console', 'support', 'liste', q] as const,
  staff: ['console', 'staff'] as const,
  supportTicket: (id: string) => ['console', 'support', id] as const,
};

/** Console reverrouillée côté serveur (15 minutes sans activité). */
export const isLocked = (error: unknown) =>
  error instanceof ApiError && error.code === 'CONSOLE_LOCKED';

export function useConsoleSession() {
  return useQuery({ queryKey: consoleKeys.session, queryFn: consoleApi.session });
}

/** Requête de la console : un reverrouillage renvoie à l'écran de déverrouillage. */
function useConsoleQuery<T>(
  queryKey: readonly string[],
  queryFn: () => Promise<T>,
  enabled = true,
  /** Relecture tant qu'un travail continue côté serveur (envoi en cours). */
  refetchInterval?: (data: T | undefined) => number | false,
) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey,
    queryFn: async () => {
      try {
        const data = await queryFn();
        // La requête a prolongé le déverrouillage : l'échéance affichée suit.
        void queryClient.invalidateQueries({ queryKey: consoleKeys.session });
        return data;
      } catch (error) {
        if (isLocked(error)) void queryClient.invalidateQueries({ queryKey: consoleKeys.session });
        throw error;
      }
    },
    retry: (count, error) => !isLocked(error) && count < 2,
    enabled,
    refetchInterval: refetchInterval ? (query) => refetchInterval(query.state.data) : undefined,
  });
}

export const useClients = (enabled = true) =>
  useConsoleQuery(consoleKeys.clients, consoleApi.clients, enabled);
export const useUsage = (days: number) =>
  useConsoleQuery(consoleKeys.usage(days), () => consoleApi.usage(days));
export const useClientDetail = (id: string) =>
  useConsoleQuery(consoleKeys.client(id), () => consoleApi.client(id));
export const useClientAccount = (id: string) =>
  useConsoleQuery(consoleKeys.account(id), () => consoleApi.account(id));
export const useBanners = () => useConsoleQuery(consoleKeys.banners, consoleApi.banners);
export const useMailings = () => useConsoleQuery(consoleKeys.mailings, consoleApi.mailings);
/** Un e-mail et ses destinataires, relu toutes les 2 secondes pendant l'envoi. */
export const useMailing = (id: string) =>
  useConsoleQuery(
    consoleKeys.mailing(id),
    () => consoleApi.mailing(id),
    true,
    (data) => (data?.recipients.some((r) => r.status === 'en_attente') ? 2000 : false),
  );
export const useAudit = () => useConsoleQuery(consoleKeys.audit, consoleApi.audit);
export const useStaff = () => useConsoleQuery(consoleKeys.staff, consoleApi.staff);
export const useSupport = (q = '', enabled = true) =>
  useConsoleQuery(consoleKeys.supportSearch(q), () => consoleApi.support(q), enabled);
export const useSupportTicket = (organisationId: string, id: string) =>
  useConsoleQuery(consoleKeys.supportTicket(id), () =>
    consoleApi.supportTicket(organisationId, id),
  );

function useConsoleMutation<V, R>(fn: (variables: V) => Promise<R>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['console'] }),
    onError: (error) => {
      if (isLocked(error)) void queryClient.invalidateQueries({ queryKey: consoleKeys.session });
    },
  });
}

export const useCreateClient = () => useConsoleMutation(consoleApi.createClient);
export const useSaveLicence = () =>
  useConsoleMutation(({ id, licence }: { id: string; licence: Licence }) =>
    consoleApi.saveLicence(id, licence),
  );
export const useReplySupportTicket = (organisationId: string, id: string) =>
  useConsoleMutation((body: ConsoleSupportReply) =>
    consoleApi.replySupportTicket(organisationId, id, body),
  );
export const useUpdateSupportTicket = (organisationId: string, id: string) =>
  useConsoleMutation((body: ConsoleSupportUpdate) =>
    consoleApi.updateSupportTicket(organisationId, id, body),
  );

/** Écriture dans le registre commercial d'un client (interlocuteurs, contrats, notes). */
export const useAccountMutation = <V, R>(fn: (variables: V) => Promise<R>) =>
  useConsoleMutation(fn);
