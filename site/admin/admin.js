const $ = selector => document.querySelector(selector);
let csrfToken = '';

async function request(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (options.method && options.method !== 'GET') headers['X-CSRF-Token'] = csrfToken;
  const response = await fetch(path, { ...options, headers, credentials: 'same-origin' });
  const data = response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Richiesta non riuscita (${response.status}).`);
  if (data.csrfToken) csrfToken = data.csrfToken;
  return data;
}

async function loadCsrf() {
  const data = await request('/api/admin/csrf');
  csrfToken = data.token;
}

function showStatus(message, isError = false) {
  const status = $('#status');
  status.textContent = message;
  status.classList.toggle('error', isError);
}

async function refresh() {
  const data = await request('/api/admin/overview');
  $('#loginPanel').hidden = true;
  $('#dashboard').hidden = false;
  $('#adminIdentity').textContent = `Accesso come ${$('#loginForm [name=email]').value}`;
  const campaign = data.campaign;
  const ends = campaign.closes_at ? new Date(campaign.closes_at).toLocaleString('it-IT') : 'non ancora avviata';
  $('#campaignSummary').textContent = `Stato: ${campaign.status}. Scadenza: ${ends}. Partecipazioni: ${data.participationCount}.`;
  $('#startButton').disabled = campaign.status !== 'draft';
  $('#closeButton').disabled = campaign.status !== 'active';
  const proposals = $('#proposals');
  proposals.replaceChildren();
  if (!data.proposals.length) {
    const empty = document.createElement('p'); empty.className = 'muted'; empty.textContent = 'Nessuna proposta in attesa.'; proposals.append(empty);
  }
  for (const proposal of data.proposals) {
    const row = document.createElement('div'); row.className = 'proposal';
    const label = document.createElement('span');
    const amount = proposal.amount == null ? 'senza importo' : `€ ${new Intl.NumberFormat('it-IT').format(proposal.amount)} virtuali, conteggiati se approvata`;
    label.textContent = `${proposal.name} · ${amount} · ${new Date(proposal.created_at).toLocaleString('it-IT')}`;
    const actions = document.createElement('div'); actions.className = 'proposal-actions';
    for (const [decision, title] of [['approve', 'Approva'], ['reject', 'Rifiuta']]) {
      const button = document.createElement('button'); button.textContent = title;
      button.className = decision === 'reject' ? 'danger' : '';
      button.addEventListener('click', async () => {
        button.disabled = true;
        try { await request(`/api/admin/proposals/${proposal.id}/${decision}`, { method: 'POST', body: '{}' }); showStatus('Proposta aggiornata.'); await refresh(); }
        catch (error) { showStatus(error.message, true); button.disabled = false; }
      });
      actions.append(button);
    }
    row.append(label, actions); proposals.append(row);
  }
  const results = $('#results'); results.replaceChildren();
  if (campaign.status !== 'closed') { results.textContent = 'I totali restano nascosti fino alla chiusura.'; }
  else if (!data.results.recipients.length) { results.textContent = 'Nessuna partecipazione conteggiata.'; }
  else {
    for (const item of data.results.recipients) {
      const line = document.createElement('div'); line.className = 'result-line';
      const name = document.createElement('span'); name.textContent = item.name_it;
      const value = document.createElement('strong'); value.textContent = `€ ${new Intl.NumberFormat('it-IT').format(item.total)}`;
      line.append(name, value); results.append(line);
    }
  }
}

$('#loginForm').addEventListener('submit', async event => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  try {
    await request('/api/admin/login', { method: 'POST', body: JSON.stringify({ email: form.get('email'), password: form.get('password') }) });
    await refresh(); showStatus('Accesso effettuato.');
  } catch (error) { showStatus(error.message, true); }
});

$('#startButton').addEventListener('click', async () => {
  try { await request('/api/admin/campaign/start', { method: 'POST', body: JSON.stringify({ durationDays: Number($('#duration').value) }) }); showStatus('Campagna avviata.'); await refresh(); }
  catch (error) { showStatus(error.message, true); }
});

$('#closeButton').addEventListener('click', async () => {
  if (!window.confirm('Chiudere la campagna? I risultati diventeranno visibili al pubblico.')) return;
  try { await request('/api/admin/campaign/close', { method: 'POST', body: '{}' }); showStatus('Campagna chiusa; i risultati sono ora pubblici.'); await refresh(); }
  catch (error) { showStatus(error.message, true); }
});

$('#logoutButton').addEventListener('click', async () => {
  try { await request('/api/admin/logout', { method: 'POST', body: '{}' }); window.location.reload(); }
  catch (error) { showStatus(error.message, true); }
});

try {
  await loadCsrf();
  const me = await request('/api/admin/me');
  $('#loginForm [name=email]').value = me.email;
  await refresh();
} catch {
  $('#loginPanel').hidden = false;
  $('#dashboard').hidden = true;
}
