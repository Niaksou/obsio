import {
  INVOICE_STATUS_LABELS,
  INVOICE_STATUSES,
  invoiceLateness,
  invoiceStatusSchema,
  PAYMENT_TERM_DAYS,
  type ClientInvoice,
  type ClientInvoiceInput,
  type InvoiceStatus,
  BILLING_PERIOD_LABELS,
  MAILING_CATEGORY_LABELS,
  type ClientMailing,
  BILLING_PERIODS,
  CONTACT_ROLE_LABELS,
  CONTACT_ROLES,
  LICENCE_PLAN_LABELS,
  LICENCE_PLANS,
  ORDER_FORM_MAX_BYTES,
  billingPeriodSchema,
  contactRoleSchema,
  licencePlanSchema,
  type ClientContact,
  type ClientContract,
  type ClientContractInput,
} from '@obsio/shared';
import { FileText, Mail, Pencil, Phone, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { uploadToStorage } from '../api.js';
import { ConfirmButton } from '../components/ConfirmButton.js';
import { Loading } from '../components/Loading.js';
import { MutationError } from '../components/MutationError.js';
import { formatSize, formatTime } from '../support/SupportThread.js';
import { consoleApi, useAccountMutation, useClientAccount } from './api.js';

// Fiche commerciale d'un client dans la console : contrat, facturation, interlocuteurs, notes.
// Registre de l'éditeur : jamais montré au client ni compris dans son export.

const iconProps = { size: 16, strokeWidth: 1.5, 'aria-hidden': true } as const;

const euros = new Intl.NumberFormat('fr-FR', {
  style: 'currency',
  currency: 'EUR',
  maximumFractionDigits: 2,
});
const dayFormat = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const formatDay = (day: string) => dayFormat.format(new Date(`${day}T00:00:00Z`));

export function AccountSections({ clientId }: { clientId: string }) {
  const { data, error, isPending } = useClientAccount(clientId);
  if (isPending) return <Loading inline />;
  if (error) return <p className="error">{error.message}</p>;
  return (
    <>
      <ContractSection clientId={clientId} contracts={data.contracts} />
      <InvoicesSection
        clientId={clientId}
        invoices={data.invoices}
        contract={data.contracts[0] ?? null}
      />
      <ContactsSection clientId={clientId} contacts={data.contacts} />
      <NotesSection clientId={clientId} notes={data.notes} />
      {data.mailings.length > 0 && <MailingsSection mailings={data.mailings} />}
    </>
  );
}

// --- Contrat

function priceLabel(contract: ClientContract) {
  if (contract.priceCents === null) return 'Prix à préciser';
  return `${euros.format(contract.priceCents / 100)} HT ${BILLING_PERIOD_LABELS[contract.billingPeriod]}`;
}

function periodLabel(contract: ClientContract) {
  const from = `Du ${formatDay(contract.startsOn)}`;
  if (!contract.endsOn) return `${from}, sans fin`;
  return `${from} au ${formatDay(contract.endsOn)}${contract.tacitRenewal ? ', reconduction tacite' : ''}`;
}

function ContractSection({
  clientId,
  contracts,
}: {
  clientId: string;
  contracts: ClientContract[];
}) {
  const [editing, setEditing] = useState<ClientContract | 'new' | null>(null);
  const [current, ...previous] = contracts;

  return (
    <section className="usage-card account-card">
      <div className="usage-card-head">
        <h2>Contrat</h2>
        {!editing && (
          <button type="button" className="secondary" onClick={() => setEditing('new')}>
            <Plus {...iconProps} />
            {current ? 'Nouveau contrat' : 'Ajouter le contrat'}
          </button>
        )}
      </div>
      {editing ? (
        <ContractForm
          clientId={clientId}
          contract={editing === 'new' ? null : editing}
          onDone={() => setEditing(null)}
        />
      ) : current ? (
        <ContractSummary contract={current} onEdit={() => setEditing(current)} />
      ) : (
        <p className="hint">Aucun contrat enregistré</p>
      )}
      {!editing && previous.length > 0 && (
        <details className="account-history">
          <summary>
            Contrats précédents <span className="count">{previous.length}</span>
          </summary>
          <ul className="account-list">
            {previous.map((contract) => (
              <li key={contract.id}>
                <span>
                  {LICENCE_PLAN_LABELS[contract.plan]} · {priceLabel(contract)}
                </span>
                <small>{periodLabel(contract)}</small>
                <OrderFormLink contract={contract} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function OrderFormLink({ contract }: { contract: ClientContract }) {
  if (!contract.orderForm) return null;
  return (
    <a className="account-file" href={contract.orderForm.url} download={contract.orderForm.name}>
      <FileText {...iconProps} />
      <span>{contract.orderForm.name}</span>
      <small>{formatSize(contract.orderForm.size)}</small>
    </a>
  );
}

function ContractSummary({ contract, onEdit }: { contract: ClientContract; onEdit: () => void }) {
  return (
    <div className="account-contract">
      <p className="account-figure">{priceLabel(contract)}</p>
      <dl className="details">
        <dt>Formule</dt>
        <dd>{LICENCE_PLAN_LABELS[contract.plan]}</dd>
        <dt>Signé le</dt>
        <dd>{formatDay(contract.signedOn)}</dd>
        <dt>Période</dt>
        <dd>{periodLabel(contract)}</dd>
        {contract.note && (
          <>
            <dt>Note</dt>
            <dd className="account-text">{contract.note}</dd>
          </>
        )}
      </dl>
      <div className="account-row-actions">
        <OrderFormLink contract={contract} />
        <button type="button" className="quiet" onClick={onEdit}>
          <Pencil {...iconProps} />
          Modifier
        </button>
      </div>
    </div>
  );
}

function ContractForm({
  clientId,
  contract,
  onDone,
}: {
  clientId: string;
  contract: ClientContract | null;
  onDone: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const save = useAccountMutation(async (input: ClientContractInput) => {
    const body = { ...input };
    if (file) {
      const post = await consoleApi.orderFormUpload(clientId, file.size);
      await uploadToStorage(post, file);
      body.orderForm = { key: post.key, name: file.name };
    }
    return contract
      ? consoleApi.saveContract(clientId, contract.id, body)
      : consoleApi.addContract(clientId, body);
  });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? '').trim();
    const price = text('price').replace(',', '.').replace(/\s/g, '');
    save.mutate(
      {
        signedOn: text('signedOn'),
        startsOn: text('startsOn'),
        endsOn: text('endsOn') || null,
        plan: licencePlanSchema.parse(text('plan')),
        priceCents: price ? Math.round(Number(price) * 100) : null,
        billingPeriod: billingPeriodSchema.parse(text('billingPeriod')),
        tacitRenewal: form.get('tacitRenewal') === 'on',
        note: text('note') || null,
        orderForm: null,
      },
      { onSuccess: onDone },
    );
  }

  return (
    <form className="console-form account-form" onSubmit={onSubmit}>
      <div className="console-fields">
        <label>
          Formule
          <select name="plan" defaultValue={contract?.plan ?? 'standard'}>
            {LICENCE_PLANS.map((plan) => (
              <option key={plan} value={plan}>
                {LICENCE_PLAN_LABELS[plan]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Signé le
          <input type="date" name="signedOn" required defaultValue={contract?.signedOn} />
        </label>
        <label>
          Prix HT (€)
          <input
            name="price"
            inputMode="decimal"
            pattern="[0-9\s]+([,.][0-9]{1,2})?"
            placeholder="À préciser"
            defaultValue={
              contract?.priceCents != null
                ? String(contract.priceCents / 100).replace('.', ',')
                : ''
            }
          />
        </label>
        <label>
          Facturé
          <select name="billingPeriod" defaultValue={contract?.billingPeriod ?? 'annuel'}>
            {BILLING_PERIODS.map((period) => (
              <option key={period} value={period}>
                {BILLING_PERIOD_LABELS[period]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Début
          <input type="date" name="startsOn" required defaultValue={contract?.startsOn} />
        </label>
        <label>
          Fin
          <input type="date" name="endsOn" defaultValue={contract?.endsOn ?? ''} />
        </label>
        <label className="wide checkbox">
          <input
            type="checkbox"
            name="tacitRenewal"
            defaultChecked={contract?.tacitRenewal ?? false}
          />
          Reconduction tacite à la fin
        </label>
        <label className="wide">
          Note
          <textarea name="note" rows={2} maxLength={2000} defaultValue={contract?.note ?? ''} />
        </label>
        <label className="wide">
          Bon de commande signé (PDF, 10 Mo au plus)
          {contract?.orderForm && !file && (
            <span className="hint">
              Actuel : {contract.orderForm.name}. Un nouveau fichier le remplace.
            </span>
          )}
          <input
            type="file"
            accept="application/pdf"
            onChange={(event) => {
              const picked = event.target.files?.[0] ?? null;
              setFileError(null);
              if (
                picked &&
                (picked.type !== 'application/pdf' || picked.size > ORDER_FORM_MAX_BYTES)
              ) {
                setFileError('Un PDF de 10 Mo au plus');
                event.target.value = '';
                setFile(null);
                return;
              }
              setFile(picked);
            }}
          />
        </label>
      </div>
      {fileError && <p className="error">{fileError}</p>}
      <MutationError error={save.error} />
      <div className="console-actions">
        <button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Enregistrement…' : 'Enregistrer'}
        </button>
        <button type="button" className="quiet" onClick={onDone}>
          Annuler
        </button>
      </div>
    </form>
  );
}

// --- Facturation (suivi à la main : les factures sont faites dans l'outil de facturation)

/** Aujourd'hui à Paris, AAAA-MM-JJ. */
const parisToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' });

const addDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const centsInput = (cents: number) => String(cents / 100).replace('.', ',');

function invoiceDates(invoice: ClientInvoice) {
  switch (invoice.status) {
    case 'a_envoyer':
      return `À envoyer le ${formatDay(invoice.plannedOn)}`;
    case 'envoyee':
      return `Envoyée le ${formatDay(invoice.sentOn!)}${invoice.dueOn ? `, échéance le ${formatDay(invoice.dueOn)}` : ''}`;
    case 'payee':
      return `Payée le ${formatDay(invoice.paidOn!)}`;
    case 'annulee':
      return `Prévue le ${formatDay(invoice.plannedOn)}`;
  }
}

function InvoicesSection({
  clientId,
  invoices,
  contract,
}: {
  clientId: string;
  invoices: ClientInvoice[];
  contract: ClientContract | null;
}) {
  const [editing, setEditing] = useState<ClientInvoice | 'new' | null>(null);
  const today = parisToday();
  const open = invoices.filter((i) => i.status === 'a_envoyer' || i.status === 'envoyee');
  const closed = invoices.filter((i) => !open.includes(i));
  const awaited = invoices
    .filter((i) => i.status === 'envoyee')
    .reduce((sum, i) => sum + i.amountCents, 0);

  const row = (invoice: ClientInvoice) => {
    const late = invoiceLateness(invoice, today);
    return (
      <li key={invoice.id} className={late ? 'account-invoice late' : 'account-invoice'}>
        <div>
          <span className="account-name">
            {invoice.label} · {euros.format(invoice.amountCents / 100)} HT
          </span>
          <small>
            <span className={`invoice-status invoice-${invoice.status}`}>
              {late === 'paiement'
                ? 'Impayée'
                : late === 'envoi'
                  ? 'En retard'
                  : INVOICE_STATUS_LABELS[invoice.status]}
            </span>
            {' · '}
            {invoiceDates(invoice)}
            {invoice.number && ` · n° ${invoice.number}`}
          </small>
          {invoice.note && <small className="account-text">{invoice.note}</small>}
        </div>
        <button
          type="button"
          className="quiet icon-only"
          aria-label={`Modifier ${invoice.label}`}
          onClick={() => setEditing(invoice)}
        >
          <Pencil {...iconProps} />
        </button>
      </li>
    );
  };

  return (
    <section className="usage-card account-card">
      <div className="usage-card-head">
        <h2>Facturation</h2>
        {!editing && (
          <button type="button" className="secondary" onClick={() => setEditing('new')}>
            <Plus {...iconProps} />
            Facture à suivre
          </button>
        )}
      </div>
      {awaited > 0 && !editing && (
        <p className="hint">À encaisser : {euros.format(awaited / 100)} HT</p>
      )}
      {editing ? (
        <InvoiceForm
          clientId={clientId}
          invoice={editing === 'new' ? null : editing}
          contract={contract}
          onDone={() => setEditing(null)}
        />
      ) : open.length > 0 ? (
        <ul className="account-list">{open.map(row)}</ul>
      ) : (
        <p className="hint">Aucune facture à envoyer ni en attente de paiement</p>
      )}
      {!editing && closed.length > 0 && (
        <details className="account-history">
          <summary>
            Payées et annulées <span className="count">{closed.length}</span>
          </summary>
          <ul className="account-list">{closed.map(row)}</ul>
        </details>
      )}
    </section>
  );
}

function InvoiceForm({
  clientId,
  invoice,
  contract,
  onDone,
}: {
  clientId: string;
  invoice: ClientInvoice | null;
  contract: ClientContract | null;
  onDone: () => void;
}) {
  const today = parisToday();
  const [status, setStatus] = useState<InvoiceStatus>(invoice?.status ?? 'a_envoyer');
  const [sentOn, setSentOn] = useState(invoice?.sentOn ?? '');
  const [dueOn, setDueOn] = useState(invoice?.dueOn ?? '');
  const [paidOn, setPaidOn] = useState(invoice?.paidOn ?? '');
  const save = useAccountMutation((input: ClientInvoiceInput) =>
    invoice
      ? consoleApi.saveInvoice(clientId, invoice.id, input)
      : consoleApi.addInvoice(clientId, input),
  );
  const sent = status === 'envoyee' || status === 'payee';

  function changeStatus(next: InvoiceStatus) {
    setStatus(next);
    // Dates proposées : envoi aujourd'hui et échéance à 30 jours, paiement aujourd'hui.
    if ((next === 'envoyee' || next === 'payee') && !sentOn) {
      setSentOn(today);
      if (!dueOn) setDueOn(addDays(today, PAYMENT_TERM_DAYS));
    }
    if (next === 'payee' && !paidOn) setPaidOn(today);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? '').trim();
    const amount = text('amount').replace(',', '.').replace(/\s/g, '');
    save.mutate(
      {
        label: text('label'),
        amountCents: Math.round(Number(amount) * 100),
        plannedOn: text('plannedOn'),
        status,
        number: text('number') || null,
        sentOn: sent ? sentOn || null : null,
        dueOn: sent ? dueOn || null : null,
        paidOn: status === 'payee' ? paidOn || null : null,
        note: text('note') || null,
      },
      { onSuccess: onDone },
    );
  }

  const defaultAmount =
    invoice != null
      ? centsInput(invoice.amountCents)
      : contract?.priceCents != null
        ? centsInput(contract.priceCents)
        : '';

  return (
    <form className="console-form account-form" onSubmit={onSubmit}>
      <div className="console-fields">
        <label className="wide">
          Libellé
          <input
            name="label"
            required
            maxLength={200}
            defaultValue={invoice?.label ?? `Abonnement ${today.slice(0, 4)}`}
          />
        </label>
        <label>
          Montant HT (€)
          <input
            name="amount"
            required
            inputMode="decimal"
            pattern="[0-9\s]+([,.][0-9]{1,2})?"
            defaultValue={defaultAmount}
          />
        </label>
        <label>
          À envoyer le
          <input type="date" name="plannedOn" required defaultValue={invoice?.plannedOn ?? today} />
        </label>
        <label>
          État
          <select
            value={status}
            onChange={(event) => changeStatus(invoiceStatusSchema.parse(event.target.value))}
          >
            {INVOICE_STATUSES.map((value) => (
              <option key={value} value={value}>
                {INVOICE_STATUS_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
        <label>
          N° de facture
          <input
            name="number"
            maxLength={50}
            placeholder="Celui de l’outil de facturation"
            defaultValue={invoice?.number ?? ''}
          />
        </label>
        {sent && (
          <>
            <label>
              Envoyée le
              <input
                type="date"
                required
                value={sentOn}
                onChange={(event) => setSentOn(event.target.value)}
              />
            </label>
            <label>
              Échéance de paiement
              <input
                type="date"
                min={sentOn || undefined}
                value={dueOn}
                onChange={(event) => setDueOn(event.target.value)}
              />
            </label>
          </>
        )}
        {status === 'payee' && (
          <label>
            Payée le
            <input
              type="date"
              required
              value={paidOn}
              onChange={(event) => setPaidOn(event.target.value)}
            />
          </label>
        )}
        <label className="wide">
          Note
          <textarea name="note" rows={2} maxLength={2000} defaultValue={invoice?.note ?? ''} />
        </label>
      </div>
      <MutationError error={save.error} />
      <div className="console-actions">
        <button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Enregistrement…' : 'Enregistrer'}
        </button>
        <button type="button" className="quiet" onClick={onDone}>
          Annuler
        </button>
      </div>
    </form>
  );
}

// --- Interlocuteurs

function ContactsSection({ clientId, contacts }: { clientId: string; contacts: ClientContact[] }) {
  const [editing, setEditing] = useState<ClientContact | 'new' | null>(null);
  const remove = useAccountMutation((contactId: string) =>
    consoleApi.removeContact(clientId, contactId),
  );

  return (
    <section className="usage-card account-card">
      <div className="usage-card-head">
        <h2>Interlocuteurs</h2>
        {!editing && (
          <button type="button" className="secondary" onClick={() => setEditing('new')}>
            <Plus {...iconProps} />
            Ajouter
          </button>
        )}
      </div>
      {editing && (
        <ContactForm
          clientId={clientId}
          contact={editing === 'new' ? null : editing}
          onDone={() => setEditing(null)}
        />
      )}
      {contacts.length === 0 && !editing ? (
        <p className="hint">Aucun interlocuteur enregistré</p>
      ) : (
        <ul className="account-list">
          {contacts.map((contact) => (
            <li key={contact.id} className="account-contact">
              <div>
                <span className="account-name">{contact.name}</span>
                <small>
                  {CONTACT_ROLE_LABELS[contact.role]}
                  {contact.jobTitle && ` · ${contact.jobTitle}`}
                </small>
              </div>
              <div className="account-reach">
                {contact.email && (
                  <a href={`mailto:${contact.email}`}>
                    <Mail {...iconProps} />
                    {contact.email}
                  </a>
                )}
                {contact.phone && (
                  <a href={`tel:${contact.phone.replace(/[^0-9+]/g, '')}`}>
                    <Phone {...iconProps} />
                    {contact.phone}
                  </a>
                )}
              </div>
              <div className="account-row-actions">
                <button
                  type="button"
                  className="quiet icon-only"
                  aria-label={`Modifier ${contact.name}`}
                  onClick={() => setEditing(contact)}
                >
                  <Pencil {...iconProps} />
                </button>
                <ConfirmButton
                  label="Supprimer"
                  confirmLabel="Supprimer ses coordonnées"
                  disabled={remove.isPending}
                  onConfirm={() => remove.mutate(contact.id)}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      <MutationError error={remove.error} />
    </section>
  );
}

function ContactForm({
  clientId,
  contact,
  onDone,
}: {
  clientId: string;
  contact: ClientContact | null;
  onDone: () => void;
}) {
  const save = useAccountMutation((body: Parameters<typeof consoleApi.addContact>[1]) =>
    contact
      ? consoleApi.saveContact(clientId, contact.id, body)
      : consoleApi.addContact(clientId, body),
  );

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? '').trim();
    save.mutate(
      {
        name: text('name'),
        role: contactRoleSchema.parse(text('role')),
        jobTitle: text('jobTitle'),
        email: text('email'),
        phone: text('phone'),
      },
      { onSuccess: onDone },
    );
  }

  return (
    <form className="console-form account-form" onSubmit={onSubmit}>
      <div className="console-fields">
        <label>
          Nom
          <input name="name" required maxLength={200} defaultValue={contact?.name} />
        </label>
        <label>
          Rôle
          <select name="role" defaultValue={contact?.role ?? 'decideur'}>
            {CONTACT_ROLES.map((role) => (
              <option key={role} value={role}>
                {CONTACT_ROLE_LABELS[role]}
              </option>
            ))}
          </select>
        </label>
        <label className="wide">
          Fonction
          <input name="jobTitle" maxLength={200} defaultValue={contact?.jobTitle ?? ''} />
        </label>
        <label>
          E-mail
          <input name="email" type="email" maxLength={254} defaultValue={contact?.email ?? ''} />
        </label>
        <label>
          Téléphone
          <input name="phone" type="tel" maxLength={40} defaultValue={contact?.phone ?? ''} />
        </label>
      </div>
      <MutationError error={save.error} />
      <div className="console-actions">
        <button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Enregistrement…' : 'Enregistrer'}
        </button>
        <button type="button" className="quiet" onClick={onDone}>
          Annuler
        </button>
      </div>
    </form>
  );
}

// --- Notes internes

function NotesSection({
  clientId,
  notes,
}: {
  clientId: string;
  notes: { id: string; createdAt: string; authorName: string; body: string }[];
}) {
  const [body, setBody] = useState('');
  const add = useAccountMutation((text: string) => consoleApi.addNote(clientId, text));

  return (
    <section className="usage-card account-card">
      <div className="usage-card-head">
        <h2>Notes internes</h2>
        <p className="hint">Visibles de l’équipe Obsio seulement, ni modifiées ni supprimées</p>
      </div>
      <form
        className="account-note-form"
        onSubmit={(event) => {
          event.preventDefault();
          const text = body.trim();
          if (text) add.mutate(text, { onSuccess: () => setBody('') });
        }}
      >
        <label className="visually-hidden" htmlFor={`note-${clientId}`}>
          Nouvelle note
        </label>
        <textarea
          id={`note-${clientId}`}
          rows={2}
          maxLength={5000}
          placeholder="Appel, rendez-vous, demande du client…"
          value={body}
          onChange={(event) => setBody(event.target.value)}
        />
        <div className="console-actions">
          <button type="submit" className="secondary" disabled={add.isPending || !body.trim()}>
            {add.isPending ? 'Ajout…' : 'Ajouter la note'}
          </button>
        </div>
        <MutationError error={add.error} />
      </form>
      {notes.length > 0 && (
        <ol className="account-notes">
          {notes.map((note) => (
            <li key={note.id}>
              <p className="account-note-head">
                <strong>{note.authorName}</strong>
                <time dateTime={note.createdAt}>{formatTime(note.createdAt)}</time>
              </p>
              <p className="account-text">{note.body}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

// --- E-mails reçus (annonces de la console)

function MailingsSection({ mailings }: { mailings: ClientMailing[] }) {
  return (
    <section className="usage-card account-card">
      <div className="usage-card-head">
        <h2>E-mails reçus</h2>
        <p className="hint">Annonces envoyées à ses admins depuis la console</p>
      </div>
      <ul className="account-list">
        {mailings.map((mailing) => (
          <li key={mailing.id}>
            <Link to={`/console/annonces/emails/${mailing.id}`} className="account-name">
              {mailing.subject}
            </Link>
            <small>
              {MAILING_CATEGORY_LABELS[mailing.category]} · {formatTime(mailing.createdAt)} ·{' '}
              {mailing.recipients
                .map((r) =>
                  r.status === 'envoye'
                    ? r.email
                    : `${r.email} (${r.status === 'echec' ? 'en échec' : 'en attente'})`,
                )
                .join(', ')}
            </small>
          </li>
        ))}
      </ul>
    </section>
  );
}
