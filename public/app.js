    // Langue de la page (<html lang>, fr par défaut) et ses textes : window.RADIV_I18N est injecté par le serveur pour les langues autres que le français
    // (voir backend/src/lib/i18n.php) ; les textes français restent écrits ici et servent de repli.
    const LANG = (document.documentElement.lang || 'fr').slice(0, 2);
    const I18N = window.RADIV_I18N || {};
    const tr = (key, fallback, vars) => {
      let text = I18N[key] ?? fallback;
      if (vars) for (const name of Object.keys(vars)) text = text.split(`{${name}}`).join(String(vars[name]));
      return text;
    };
    const LOCALE = { fr: 'fr-FR', en: 'en-GB', de: 'de-DE' }[LANG] || 'fr-FR';
    const langQuery = LANG === 'fr' ? '' : `?lang=${LANG}`;
    // Adresse de l'API : relative à la racine du site même depuis /en/ ou /de/.
    const apiUrl = window.RADIOPROTECTION_API_URL || 'api';
    const API_BASE = (/^(?:[a-z]+:)?\/\//i.test(apiUrl) || apiUrl.startsWith('/') ? apiUrl : `/${apiUrl}`).replace(/\/+$/, '');
    const SITE_URL = window.RADIOPROTECTION_SITE_URL || window.location.origin;
    let LAST_UPDATED = '';
    let SITE_NAME = window.RADIOPROTECTION_SITE_NAME || (() => {
      try {
        return new URL(SITE_URL).hostname.replace(/^www\./, '');
      } catch (_) {
        return 'Nom du site';
      }
    })();
    let COPYRIGHT_OWNER = window.RADIOPROTECTION_COPYRIGHT_OWNER || SITE_NAME;
    const $ = (id) => document.getElementById(id);
    const escapeHtml = (value) => String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
    // N'accepte qu'un schéma http(s): une valeur javascript: s'exécuterait au clic.
    const safeHttpUrl = (value) => {
      if (!value) return null;
      try {
        const parsed = new URL(String(value), window.location.origin);
        return (parsed.protocol === 'https:' || parsed.protocol === 'http:') ? parsed.href : null;
      } catch { return null; }
    };

    let isotopes = [];
    // Saisie attendue par isotope, annoncée par le serveur (/api/config, isotope_inputs) : "required" / "optional" / "ignored"
    // pour dose_rate, benign_activity_mbq, benign_fixation_pct, user_period_days. Repli ci-dessous si le serveur n'annonce rien.
    let isotopeInputs = {};
    function inputsFor(code) {
      if (isotopeInputs[code]) return isotopeInputs[code];
      const standard = { dose_rate: 'required', benign_activity_mbq: 'ignored', benign_fixation_pct: 'ignored', user_period_days: 'optional' };
      if (code === 'iode131_benin') return { ...standard, dose_rate: 'ignored', benign_activity_mbq: 'required', benign_fixation_pct: 'required' };
      if (code === 'non_defini') return { ...standard, user_period_days: 'required' };
      return standard;
    }
    // Isotope dont le débit de dose se calcule depuis l'activité et la fixation (le débit n'est alors pas saisi).
    const usesActivityInputs = (code) => inputsFor(code).dose_rate === 'ignored' && inputsFor(code).benign_activity_mbq !== 'ignored';
    const periodRequired = (code) => inputsFor(code).user_period_days === 'required';
    let cureOptionsByIsotope = {};
    let selectedCureCount = 1;
    let selectedCalculationMode = null; // null = un seul calcul (site public) ; renseigné seulement sur la page de test de l'administration
    let sfmnCalculatorUrl = '';
    let lastResult = null;
    let latestRequestId = 0;
    const audienceMeta = {
      conjoint_plus_60: { label: 'Proximité, y compris la nuit, avec son/sa conjoint(e) de plus de 60 ans', condition: 'Exposition : 8 h à 0,3 m (nuit) + 3 h à 1 m · limite de dose : 15 mSv' },
      conjoint_moins_60: { label: 'Proximité, y compris la nuit, avec son/sa conjoint(e) de moins de 60 ans', condition: 'Exposition : 8 h à 0,3 m (nuit) + 3 h à 1 m · limite de dose : 3 mSv' },
      conjointe_enceinte: { label: 'Proximité, y compris la nuit, avec une conjointe enceinte', condition: 'Exposition : 8 h à 0,3 m (nuit) + 3 h à 1 m · limite de dose : 1 mSv' },
      transport_commun: { label: 'Déplacement en transports en commun', condition: 'Exposition : 3 h à 0,5 m · limite de dose : 1 mSv' },
      enfant_moins_3_ans: { label: 'Proximité au domicile avec un enfant de moins de 3 ans', condition: 'Exposition : 9 h à 1 m · limite de dose : 1 mSv' },
      enfant_3_11_ans: { label: 'Proximité au domicile avec un enfant de 3 à 11 ans', condition: 'Exposition : 2 h à 0,5 m + 2 h à 1 m · limite de dose : 1 mSv' },
      collegues_travail: { label: 'Présence auprès de collègues de travail', condition: 'Exposition : 6 h à 1 m · limite de dose : 1 mSv' },
      scenario_utilisateur: { label: 'Scénario utilisateur', condition: 'Exposition : h à m + h à 1 m · limite de dose : mSv' }
    };

    // Texte de référence avec ses DOI rendus cliquables (nœuds DOM : aucun HTML issu des données n'est interprété).
    function setReferenceText(el, text) {
      el.textContent = '';
      const re = /(?:https?:\/\/doi\.org\/)?(10\.\d{4,9}\/[^\s<>,;]*[^\s<>,;.])/g;
      let last = 0;
      for (const m of String(text).matchAll(re)) {
        el.append(text.slice(last, m.index));
        const a = document.createElement('a');
        a.className = 'inline-link';
        a.href = 'https://doi.org/' + m[1];
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = m[1];
        el.append(a);
        last = m.index + m[0].length;
      }
      el.append(text.slice(last));
    }

    function formatNumber(value, decimals = 2) {
      if (value === null || value === undefined || Number.isNaN(value)) return '-';
      return new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 0, maximumFractionDigits: decimals }).format(value);
    }

    let CORE_VERSION = ''; // version du moteur de calcul actif (public-config.core_version)

    function setFooterMeta() {
      // window.RADIOPROTECTION_LAST_DEPLOYED_AT est la date réelle du dernier déploiement
      // (injectée par le script de déploiement), pas la date du jour de consultation.
      const lastDeployedAt = LAST_UPDATED || window.RADIOPROTECTION_LAST_DEPLOYED_AT;
      const lastUpdatedRow = $('lastUpdatedRow');
      if (lastDeployedAt) {
        const parsed = new Date(`${lastDeployedAt}T00:00:00`);
        $('lastUpdatedLabel').textContent = Number.isNaN(parsed.getTime())
          ? lastDeployedAt
          : parsed.toLocaleDateString(LOCALE, { year: 'numeric', month: 'long', day: 'numeric' });
        lastUpdatedRow.style.display = '';
      } else {
        lastUpdatedRow.style.display = 'none';
      }
      const coreRow = $('coreVersionRow');
      if (coreRow) {
        $('coreVersionLabel').textContent = CORE_VERSION;
        coreRow.style.display = CORE_VERSION ? '' : 'none';
      }
      $('copyrightText').textContent = `© ${new Date().getFullYear()} ${COPYRIGHT_OWNER}`;
    }

    function getNumberOrNull(id) {
      const raw = $(id).value.trim();
      if (raw === '') return null;
      const value = Number(raw);
      return Number.isFinite(value) ? value : null;
    }

    function roundUnit(value) {
      return Math.round(value);
    }

    async function fetchWithTimeout(url, options = {}, timeoutMs = 12000) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        return await fetch(url, { ...options, signal: controller.signal });
      } finally {
        clearTimeout(timer);
      }
    }

    function syncActivityFromMbq() {
      const mbq = getNumberOrNull('benignActivityMbq');
      if (mbq === null) {
        $('benignActivityMci').value = '';
        updateBenignDoseRateField();
        markFormDirty();
        return;
      }
      $('benignActivityMci').value = String(roundUnit(mbq / 37));
      updateBenignDoseRateField();
      markFormDirty();
    }

    function syncActivityFromMci() {
      const mci = getNumberOrNull('benignActivityMci');
      if (mci === null) {
        $('benignActivityMbq').value = '';
        updateBenignDoseRateField();
        markFormDirty();
        return;
      }
      $('benignActivityMbq').value = String(roundUnit(mci * 37));
      updateBenignDoseRateField();
      markFormDirty();
    }

    function updateBenignDoseRateField() {
      if (!usesActivityInputs($('isotope').value)) return;
      const mbq = getNumberOrNull('benignActivityMbq');
      const fixation = getNumberOrNull('benignFixation');
      if (!(mbq > 0) || !(fixation > 0)) {
        $('doseRate').value = '';
        return;
      }
      const fixationFraction = fixation / 100;
      const computed = (2.2 * mbq * fixationFraction) / 37;
      $('doseRate').value = String(Number(computed.toFixed(4)));
    }

    async function fetchConfig() {
      const url = `${API_BASE}/config${langQuery}`;
      const response = await fetchWithTimeout(url, {}, 12000);
      if (!response.ok) {
        throw new Error(tr('err.api_down', 'API indisponible ({status}) sur {url}. Vérifiez que /api est joignable.', { status: response.status, url }));
      }
      return response.json();
    }

    async function fetchCalculation(payload) {
      const url = `${API_BASE}/calculate`;
      const response = await fetchWithTimeout(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }, 15000);
      if (!response.ok) {
        throw new Error(tr('err.api_status', 'Erreur API ({status}) sur {url}', { status: response.status, url }));
      }
      return response.json();
    }

    // Configuration du site (GET /api/public-config), lue une seule fois : branding, version du moteur et intitulés d'isotopes.
    // Renvoie null si le serveur ne répond pas (valeurs de repli).
    let publicConfigPromise = null;
    function fetchPublicConfig() {
      if (!publicConfigPromise) {
        publicConfigPromise = fetchWithTimeout(`${API_BASE}/public-config${langQuery}`, {}, 8000)
          .then((response) => (response.ok ? response.json() : null))
          .catch(() => null);
      }
      return publicConfigPromise;
    }

    let isotopeLabels = {};   // code → intitulé de RadIV (public-config.isotope_labels)

    // Intitulé affiché dans le menu : celui de RadIV ; à défaut (serveur ancien), celui du moteur, complété de la
    // situation clinique pour l'iode.
    function isotopeText(iso) {
      if (isotopeLabels[iso.api_code]) return isotopeLabels[iso.api_code];
      const withSituation = new Set(['iode131_0_fixation', 'iode131_5_fixation', 'iode131_25_fixation']);
      return withSituation.has(iso.api_code) && iso.situation ? `${iso.label} (${iso.situation})` : iso.label;
    }

    // Isotopes dans l'ordre d'affichage annoncé par le serveur (public-config.isotope_order : codes) ; ordre du moteur à défaut.
    function orderedIsotopes(config, order) {
      const list = config.isotopes || [];
      if (!Array.isArray(order)) return list;
      const byCode = new Map(list.map((iso) => [iso.api_code, iso]));
      const ordered = order.map((code) => byCode.get(code)).filter(Boolean);
      return ordered.length === list.length ? ordered : list;
    }

    function populateIsotopes(defaultIsotopeCode) {
      const visibleIsotopes = selectedCalculationMode === 'sfmn'
        ? isotopes.filter((iso) => iso.api_code !== 'non_defini')
        : isotopes;
      const fallbackCode = visibleIsotopes[0]?.api_code || '';
      const preferredCode = visibleIsotopes.some((iso) => iso.api_code === defaultIsotopeCode)
        ? defaultIsotopeCode
        : fallbackCode;
      $('isotope').innerHTML = '';
      visibleIsotopes.forEach((iso) => {
        const option = document.createElement('option');
        option.value = iso.api_code;
        option.textContent = isotopeText(iso);
        if (iso.api_code === preferredCode) option.selected = true;
        $('isotope').appendChild(option);
      });
    }

    function getAllowedCureOptions(isotopeCode) {
      return cureOptionsByIsotope[isotopeCode] || [1];
    }

    function renderCureSelector(isotopeCode) {
      const selector = $('cureSelector');
      const allowed = getAllowedCureOptions(isotopeCode);
      selector.style.display = allowed.length > 1 ? 'flex' : 'none';
      if (!allowed.includes(selectedCureCount)) selectedCureCount = 1;
      selector.querySelectorAll('button[data-cure]').forEach((button) => {
        const cure = Number(button.dataset.cure);
        button.style.display = allowed.includes(cure) ? 'inline-block' : 'none';
        button.classList.toggle('active', cure === selectedCureCount);
      });
    }

    // Période effective : saisissable seulement pour l'isotope qui n'en a pas par défaut (« Personnalisé »), sous la taille du patient.
    // (Les pages anciennes sans ce bloc gardent leur champ facultatif.)
    function togglePeriodRow(required) {
      const block = $('periodInlineBlock');
      if (block) block.hidden = !required;
    }

    function toggleBenignRows(isBenign) {
      $('benignInlineBlock').hidden = !isBenign;
      $('doseRate').readOnly = isBenign;
      $('doseRate').placeholder = isBenign ? tr('auto.ph', 'calculé automatiquement') : '';
      $('doseRateHelp').textContent = isBenign
        ? tr('auto.rate', 'Débit calculé automatiquement : 2,2 × activité (MBq) × fixation (%) / 100 / 37.')
        : tr('field.dose_rate.help', 'Saisie manuelle pour tous les radiopharmaceutiques sauf Iode-131-Bénin.');
      if (isBenign) {
        updateBenignDoseRateField();
      }
    }

    // ----- Champs de saisie déclarés par le moteur (GET config, « fields ») ----------------------------------------------------------
    // Les quatre champs de base ont leur saisie intégrée à la page. Tout AUTRE champ de la table du moteur (ajouté pour une nouvelle règle
    // de calcul) est construit ici, d'après sa description (libellé, unité, type, bornes, aide) : il apparaît sans modifier la page,
    // seulement pour les isotopes dont le profil l'utilise (isotope_inputs).
    const BUILT_IN_FIELDS = ['dose_rate', 'benign_activity_mbq', 'benign_fixation_pct', 'user_period_days', 'patient_size_cm'];
    let declaredFields = [];   // description des champs (config.fields)
    let fieldLabels = {};      // code → nom affiché par RadIV (public-config.field_labels), à défaut le libellé du moteur

    function extraFields() { return declaredFields.filter((field) => !BUILT_IN_FIELDS.includes(field.code)); }
    function fieldTitle(field) {
      const label = fieldLabels[field.code] || field.label;
      return field.unit && !label.includes(field.unit) ? `${label} (${field.unit})` : label;
    }

    // Champ « taille du patient » : libellé (celui de RadIV, à défaut celui du moteur), unité et bornes lus dans la description du moteur ;
    // la saisie reste à sa place dans le formulaire.
    function applyCommonFieldMeta() {
      const field = declaredFields.find((candidate) => candidate.code === 'patient_size_cm');
      const input = $('patientSize');
      if (!field || !input) return;
      if (input.previousElementSibling) input.previousElementSibling.textContent = fieldTitle(field);
      if (field.min !== null && field.min !== undefined) input.min = String(field.min);
      if (field.max !== null && field.max !== undefined) input.max = String(field.max);
      if (field.step !== null && field.step !== undefined) input.step = String(field.step);
    }

    // Construit une fois les champs supplémentaires dans #extraFieldsBlock (absent des pages anciennes : rien à faire).
    function renderExtraFields() {
      const box = $('extraFieldsBlock');
      if (!box) return;
      box.innerHTML = '';
      extraFields().forEach((field) => {
        const wrap = document.createElement('div');
        wrap.dataset.extraField = field.code;
        wrap.hidden = true;
        const title = document.createElement('div');
        title.className = 'field-title';
        let input;
        if (field.type === 'choice') {
          input = document.createElement('select');
          const none = document.createElement('option');
          none.value = '';
          input.appendChild(none);
          (field.options || []).forEach((option) => {
            const o = document.createElement('option');
            o.value = option.value;
            o.textContent = option.label;
            input.appendChild(o);
          });
        } else {
          input = document.createElement('input');
          input.type = 'number';
          if (field.min !== null && field.min !== undefined) input.min = String(field.min);
          if (field.max !== null && field.max !== undefined) input.max = String(field.max);
          input.step = field.step === null || field.step === undefined ? 'any' : String(field.step);
        }
        input.id = `extra_${field.code}`;
        wrap.append(title, input);
        if (field.help) {
          const help = document.createElement('div');
          help.className = 'small';
          help.textContent = field.help;
          wrap.append(help);
        }
        box.appendChild(wrap);
      });
    }

    // Affiche les champs supplémentaires que l'isotope utilise, masque les autres ; « facultatif » est précisé dans le titre.
    function updateExtraFields(isotopeCode) {
      const inputs = inputsFor(isotopeCode);
      extraFields().forEach((field) => {
        const wrap = document.querySelector(`[data-extra-field="${field.code}"]`);
        if (!wrap) return;
        const need = inputs[field.code] || 'ignored';
        wrap.hidden = need === 'ignored';
        wrap.firstChild.textContent = fieldTitle(field) + (need === 'optional' ? tr('field.optional_suffix', ' — facultatif') : '');
      });
    }

    // Valeurs saisies des champs supplémentaires utilisés par l'isotope : code → nombre, texte ou null (champ vide).
    function extraPayload(isotopeCode) {
      const inputs = inputsFor(isotopeCode);
      const out = {};
      extraFields().forEach((field) => {
        if ((inputs[field.code] || 'ignored') === 'ignored' || !$(`extra_${field.code}`)) return;
        out[field.code] = field.type === 'choice' ? ($(`extra_${field.code}`).value || null) : getNumberOrNull(`extra_${field.code}`);
      });
      return out;
    }

    // Un champ obligatoire est-il renseigné ? (les champs de base doivent être strictement positifs ; un champ supplémentaire,
    // nombre ou choix, doit simplement être rempli : sa validité est contrôlée par le moteur)
    function fieldIsFilled(id) {
      if (!id.startsWith('extra_')) return getNumberOrNull(id) > 0;
      const field = extraFields().find((candidate) => `extra_${candidate.code}` === id);
      if (!field || !$(id)) return true;
      return field.type === 'choice' ? $(id).value !== '' : getNumberOrNull(id) !== null;
    }

    function getRequiredFieldIds(isotopeCode) {
      const inputs = inputsFor(isotopeCode);
      return [
        ...(inputs.dose_rate === 'required' ? ['doseRate'] : []),
        'patientSize',
        ...(inputs.benign_activity_mbq === 'required' ? ['benignActivityMbq'] : []),
        ...(inputs.benign_fixation_pct === 'required' ? ['benignFixation'] : []),
        ...(inputs.user_period_days === 'required' ? ['userPeriodDays'] : []),
        ...extraFields().filter((field) => inputs[field.code] === 'required').map((field) => `extra_${field.code}`),
      ];
    }

    function applyRequiredHighlight(isotopeCode) {
      const requiredIds = getRequiredFieldIds(isotopeCode);
      ['doseRate', 'patientSize', 'benignActivityMbq', 'benignFixation', 'userPeriodDays', ...extraFields().map((field) => `extra_${field.code}`)]
        .forEach((id) => {
          if (!$(id)) return;
          const stillEmpty = requiredIds.includes(id) && !fieldIsFilled(id);
          $(id).classList.toggle('required-field', stillEmpty);
        });

      // Sur les pages qui le demandent (index.html) : mCi suit le même état que MBq (ils
      // sont synchronisés, cf. syncActivityFromMbq/Mci), et les 4 champs du scénario
      // utilisateur sont mis en évidence en rouge tant qu'ils sont vides — contrairement à
      // userPeriodDays, qu'on ne veut pas inciter à remplir (cf. #userPeriodDays en CSS).
      if (document.body.hasAttribute('data-field-style')) {
        const mbqEmpty = requiredIds.includes('benignActivityMbq') && !(getNumberOrNull('benignActivityMbq') > 0);
        $('benignActivityMci').classList.toggle('required-field', mbqEmpty);
        ['userHours1', 'userDistance1', 'userHours2', 'userLimit'].forEach((id) => {
          $(id).classList.toggle('required-field', !(getNumberOrNull(id) > 0));
        });
      }

      renderCureSelector(isotopeCode);
    }

    function buildFriendlyErrors(selected) {
      const code = selected?.api_code || $('isotope').value;
      const missingLabels = [];
      const labels = {
        doseRate: tr('err.f.dose', 'Débit de dose à 1 m'),
        patientSize: tr('err.f.size', 'Taille du patient'),
        benignActivityMbq: tr('err.f.act', 'Activité administrée (MBq)'),
        benignFixation: tr('err.f.fix', 'Taux de fixation (%)'),
        userPeriodDays: tr('err.f.per', 'Période effective (j)')
      };
      extraFields().forEach((field) => { labels[`extra_${field.code}`] = fieldTitle(field); });
      getRequiredFieldIds(code).forEach((id) => {
        if (!fieldIsFilled(id)) missingLabels.push(labels[id]);
      });

      if (!missingLabels.length) return [];
      const isotopeLabel = isotopeLabels[code] || selected?.label || code;
      return [tr('err.missing', 'Pour « {isotope} », merci de renseigner : {liste}.', { isotope: isotopeLabel, liste: missingLabels.join(', ') })];
    }

    function buildPayload() {
      const isotopeCode = $('isotope').value;
      const allowedCures = getAllowedCureOptions(isotopeCode);
      if (!allowedCures.includes(selectedCureCount)) {
        selectedCureCount = 1;
        renderCureSelector(isotopeCode);
      }
      return {
        provider: window.RADIOPROTECTION_SITE_NAME || window.location.hostname, // origine de la requête : le site lui-même
        ...(LANG !== 'fr' ? { lang: LANG } : {}), // libellés de la réponse dans la langue de la page
        ...(selectedCalculationMode ? { calculation_mode: selectedCalculationMode } : {}),
        isotope_code: isotopeCode,
        dose_rate: inputsFor(isotopeCode).dose_rate === 'ignored' ? null : getNumberOrNull('doseRate'),
        patient_size_cm: getNumberOrNull('patientSize'),
        // Période imposée : seulement pour l'isotope qui l'exige (la page n'affiche le champ que dans ce cas).
        user_period_days: !$('periodInlineBlock') || periodRequired(isotopeCode) ? getNumberOrNull('userPeriodDays') : null,
        user_hours_1: getNumberOrNull('userHours1'),
        user_distance_1: getNumberOrNull('userDistance1'),
        user_hours_2: getNumberOrNull('userHours2'),
        user_limit: getNumberOrNull('userLimit'),
        benign_activity_mbq: getNumberOrNull('benignActivityMbq'),
        benign_fixation_pct: getNumberOrNull('benignFixation'),
        ...extraPayload(isotopeCode),
        cure_count: selectedCureCount
      };
    }

    function hasAllRequiredFields(isotopeCode) {
      return getRequiredFieldIds(isotopeCode).every((id) => fieldIsFilled(id));
    }

    function clearDisplayedResults() {
      lastResult = null;
      $('effectiveDaysText').textContent = tr('res.none', 'Période effective utilisée, en jours : -');
      $('effectiveHoursText').textContent = tr('res.none_h', 'Période effective utilisée, en heures : -');
      $('resultsBody').innerHTML = '';
      updateResultsVisibility();
      document.dispatchEvent(new CustomEvent('radiv:clear'));
      $('errorBox').style.display = 'none';
      $('errorBox').textContent = '';
      $('durationHead').innerHTML = durationHeadHtml(false);
      const printBtn = $('printBtn');
      if (printBtn.hasAttribute('data-show-after-calc')) printBtn.hidden = true;
      showPrintLangs(false);
    }

    // En-tête de la colonne des durées : « Durée restriction (jours) », avec « après chaque cure » quand il y a plusieurs cures.
    function durationHeadHtml(perCure) {
      const text = perCure
        ? tr('tbl.duration_cure', 'Durée restriction après chaque cure (jours)')
        : tr('tbl.duration', 'Durée restriction (jours)');
      const i = text.lastIndexOf(' (');
      return i > 0 ? `${escapeHtml(text.slice(0, i))}<br>${escapeHtml(text.slice(i + 1))}` : escapeHtml(text);
    }

    function setLoadingState(isLoading) {
      $('calculateBtn').disabled = isLoading;
      $('loadingIndicator').classList.toggle('active', isLoading);
    }

    function markFormDirty() {
      latestRequestId += 1;
      setLoadingState(false);
      clearDisplayedResults();
      applyRequiredHighlight($('isotope').value);
    }

    function buildUserScenarioCondition() {
      const h1 = getNumberOrNull('userHours1');
      const d1 = getNumberOrNull('userDistance1');
      const h2 = getNumberOrNull('userHours2');
      const limit = getNumberOrNull('userLimit');
      if (h1 !== null && d1 !== null && h2 !== null && limit !== null) {
        return tr('scn.cond.user', 'Exposition : {h1} h à {d1} m + {h2} h à 1 m · limite de dose : {limit} mSv', { h1, d1, h2, limit });
      }
      return audienceMeta.scenario_utilisateur.condition;
    }

    function hasUserScenarioDefined() {
      const h1 = getNumberOrNull('userHours1');
      const d1 = getNumberOrNull('userDistance1');
      const h2 = getNumberOrNull('userHours2');
      const limit = getNumberOrNull('userLimit');
      return h1 !== null && d1 !== null && h2 !== null && limit !== null;
    }

    function syncUiForSelectedIsotope() {
      const selectedCode = $('isotope').value;
      const selected = isotopes.find((iso) => iso.api_code === selectedCode);
      const isBenign = usesActivityInputs(selectedCode);
      toggleBenignRows(isBenign);
      togglePeriodRow(periodRequired(selectedCode));
      updateExtraFields(selectedCode);
      applyRequiredHighlight(selectedCode);
      setReferenceText($('referenceText'), selected?.reference || '-');
      $('remarkText').textContent = selected?.remark || '-';
      $('effectivePeriodLabel').textContent = periodLabelText(periodRequired(selectedCode));
    }

    function periodLabelText(required) {
      return required
        ? tr('field.period.required', 'Période effective à saisir, en jours (requise pour ce choix)')
        : tr('field.period.optional', 'Période effective à forcer, en jours (facultatif : laisser vide pour la valeur du radiopharmaceutique)');
    }

    function renderFromResult(result) {
      lastResult = result;
      const printBtn = $('printBtn');
      if (printBtn.hasAttribute('data-show-after-calc')) printBtn.hidden = false;
      showPrintLangs(true);
      const selected = result.selected;
      if (selectedCalculationMode) selectedCalculationMode = result.calculation_mode || selectedCalculationMode;
      renderCalculationModeSelector();
      const isBenign = usesActivityInputs(selected.api_code);
      toggleBenignRows(isBenign);
      togglePeriodRow(periodRequired(selected.api_code));
      updateExtraFields(selected.api_code);
      applyRequiredHighlight(selected.api_code);
      const fallbackDoseRate = inputsFor(selected.api_code).dose_rate === 'ignored' ? null : getNumberOrNull('doseRate');
      const displayDoseRate = result.computed_dose_rate ?? fallbackDoseRate;
      if (isBenign) {
        if (result.computed_dose_rate === null || result.computed_dose_rate === undefined) {
          $('doseRate').value = $('doseRate').value || '';
        } else {
          $('doseRate').value = String(Number(result.computed_dose_rate.toFixed(4)));
        }
      }
      setReferenceText($('referenceText'), selected.reference || '-');
      $('remarkText').textContent = selected.remark || '-';
      renderSourceForMode(result);
      selectedCureCount = Number(result.cure_count || selectedCureCount || 1);
      renderCureSelector(selected.api_code);
      $('durationHead').innerHTML = durationHeadHtml(selectedCureCount > 1);

      $('effectivePeriodLabel').textContent = periodLabelText(periodRequired(selected.api_code));

      if (result.effective_days !== null && Number.isFinite(result.effective_days)) {
        $('effectiveDaysText').textContent = tr('res.days', 'Période effective utilisée, en jours : {x}', { x: formatNumber(result.effective_days, 2) });
        $('effectiveHoursText').textContent = tr('res.hours', 'Période effective utilisée, en heures : {x}', { x: formatNumber(result.effective_hours, 2) });
      } else {
        $('effectiveDaysText').textContent = tr('res.none', 'Période effective utilisée, en jours : -');
        $('effectiveHoursText').textContent = tr('res.none_h', 'Période effective utilisée, en heures : -');
      }

      const errorBox = $('errorBox');
      const sfmnVerbose = (() => {
        if (!(result.sfmn_debug && result.sfmn_debug.enabled)) return null;
        const debug = result.sfmn_debug || {};
        const parsing = debug.parsing || {};
        const filtered = {
          enabled: true,
          requests: debug.requests || [],
          parsing: {
            response_html_excerpt: parsing.response_html_excerpt || parsing.result_html_excerpt || null,
            response_html: parsing.response_html || parsing.result_html || null,
            parsed_summary: parsing.parsed_summary || null,
            selected_radiopharmaceutical: parsing.selected_radiopharmaceutical || null,
            radiopharmaceutical_options: parsing.radiopharmaceutical_options || null,
            cookies_forwarded: parsing.cookies_forwarded || null
          }
        };
        return JSON.stringify(filtered, null, 2);
      })();
      const sfmnVerboseEsc = sfmnVerbose
        ? sfmnVerbose.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        : null;
      if (result.errors.length) {
        const friendlyErrors = buildFriendlyErrors(selected);
        const displayedErrors = (friendlyErrors.length ? friendlyErrors : result.errors).map((error) => (
          String(error || '').includes('SFMN task=process inaccessible')
            ? 'Le calcul SFMN est temporairement indisponible. Merci de réessayer dans quelques instants.'
            : error
        ));
        errorBox.style.display = 'block';
        errorBox.innerHTML = `<strong>${escapeHtml(tr('err.title', 'Calcul impossible :'))}</strong><br>${displayedErrors.map((e) => `- ${escapeHtml(e)}`).join('<br>')}`;
        if (sfmnVerboseEsc) {
          errorBox.innerHTML += `<br><br><strong>Information :</strong><br><pre style="white-space:pre-wrap;margin:6px 0 0 0;">${sfmnVerboseEsc}</pre>`;
        }
      } else {
        if (sfmnVerboseEsc) {
          errorBox.style.display = 'block';
          errorBox.innerHTML = `<strong>Information :</strong><br><pre style="white-space:pre-wrap;margin:6px 0 0 0;">${sfmnVerboseEsc}</pre>`;
        } else {
          errorBox.style.display = 'none';
          errorBox.textContent = '';
        }
      }

      const displayRows = Array.isArray(result.rows) && result.rows.length
        ? result.rows
        : Object.entries(result.recommendations_days || {}).map(([audienceCode, value]) => {
            let condition = audienceCode === 'scenario_utilisateur'
              ? buildUserScenarioCondition()
              : (audienceMeta[audienceCode]?.condition || '-');
            // result.rows (mode local) porte déjà cette précision de façon dynamique ; ce
            // repli (mode sfmn, où le texte n'est pas fourni par l'API) la reconstruit ici,
            // seulement si le nombre de cures le justifie — même règle que api/calculation.php.
            if (audienceCode === 'transport_commun' && result.cure_count > 1) {
              condition += ' (par cure, non cumulée)';
            }
            return {
              audience_code: audienceCode,
              label: audienceMeta[audienceCode]?.label || audienceCode,
              condition,
              value
            };
          });
      const filteredRows = hasUserScenarioDefined()
        ? displayRows
        : displayRows.filter((row) => row.audience_code !== 'scenario_utilisateur');

      $('resultsBody').innerHTML = filteredRows.map((row) => `
        <tr>
          <td class="scenario">${escapeHtml(row.label)}</td>
          <td class="value">${row.value === null ? '-' : escapeHtml(row.value)}</td>
          <td class="conditions">${escapeHtml(row.condition)}</td>
        </tr>
      `).join('');
      updateResultsVisibility();
      // Point d'accroche pour des extensions de page (ex. volets de diagnostic de l'administration).
      document.dispatchEvent(new CustomEvent('radiv:result', { detail: result }));
    }

    // Période effective et tableau ne s'affichent que s'il y a des lignes de résultat.
    function updateResultsVisibility() {
      $('resultsSection').hidden = $('resultsBody').children.length === 0;
    }

    function ensureCalculationModeButtons(availableModes) {
      const container = $('calculationModeSelector');
      if (container.querySelector('button[data-mode]')) return;
      const labels = { sfmn: 'Calcul SFMN', local: 'Calcul local' };
      availableModes.forEach((mode) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.mode = mode;
        button.textContent = labels[mode] || `Calcul ${mode}`;
        container.appendChild(button);
      });
    }

    function renderCalculationModeSelector() {
      $('calculationModeSelector').querySelectorAll('button[data-mode]').forEach((button) => {
        button.classList.toggle('active', button.dataset.mode === selectedCalculationMode);
      });
    }

    function renderSourceForMode(result = null) {
      const link = $('sourceLink');
      const meta = $('sourceMeta');
      if (!link || !meta) return; // la référence figure désormais dans le bloc « Référence » en bas de page
      // Toujours la référence scientifique publiée, quel que soit le calcul affiché (jamais un simple lien vers un site).
      link.href = 'https://doi.org/10.1016/j.mednuc.2026.03.002';
      link.textContent = 'https://doi.org/10.1016/j.mednuc.2026.03.002';
      meta.textContent = '— Carlier et al., Médecine Nucléaire 2026;50:131-136';
    }

    async function renderResults() {
      const isotopeCode = $('isotope').value;
      if (!hasAllRequiredFields(isotopeCode)) {
        latestRequestId += 1;
        clearDisplayedResults();
        return;
      }

      const requestId = ++latestRequestId;
      clearDisplayedResults();
      setLoadingState(true);
      try {
        const result = await fetchCalculation(buildPayload());
        if (requestId !== latestRequestId) return;
        renderFromResult(result);
      } catch (error) {
        if (requestId !== latestRequestId) return;
        $('errorBox').style.display = 'block';
        $('errorBox').innerHTML = `<strong>${escapeHtml(tr('err.network', 'Erreur réseau/API :'))}</strong><br>- ${escapeHtml(error.message)}`;
      } finally {
        if (requestId === latestRequestId) {
          setLoadingState(false);
        }
      }
    }

    function bindEvents() {
      ['doseRate', 'patientSize', 'userPeriodDays', 'userHours1', 'userDistance1', 'userHours2', 'userLimit']
        .forEach((id) => $(id).addEventListener('input', () => {
          markFormDirty();
        }));

      $('isotope').addEventListener('input', () => {
        $('userPeriodDays').value = '';
        syncUiForSelectedIsotope();
        markFormDirty();
      });

      $('calculationModeSelector').querySelectorAll('button[data-mode]').forEach((button) => {
        button.addEventListener('click', () => {
          selectedCalculationMode = button.dataset.mode || 'sfmn';
          renderCalculationModeSelector();
          populateIsotopes($('isotope').value);
          syncUiForSelectedIsotope();
          renderSourceForMode();
          markFormDirty();
        });
      });

      $('cureSelector').querySelectorAll('button[data-cure]').forEach((button) => {
        button.addEventListener('click', () => {
          const cure = Number(button.dataset.cure);
          const allowed = getAllowedCureOptions($('isotope').value);
          if (!allowed.includes(cure)) return;
          selectedCureCount = cure;
          renderCureSelector($('isotope').value);
          markFormDirty();
        });
      });
      document.querySelectorAll('button[data-benign-fixation]').forEach((button) => {
        button.addEventListener('click', () => {
          $('benignFixation').value = button.dataset.benignFixation;
          updateBenignDoseRateField();
          markFormDirty();
        });
      });

      $('benignFixation').addEventListener('input', () => {
        updateBenignDoseRateField();
        markFormDirty();
      });
      $('benignActivityMbq').addEventListener('input', syncActivityFromMbq);
      $('benignActivityMci').addEventListener('input', syncActivityFromMci);
      $('calculateBtn').addEventListener('click', renderResults);
    }

    // Nom du site et propriétaire du copyright: lus à chaud côté serveur (backend/config/runtime.env), les
    // valeurs de config.js ne servent que d'affichage initial et de repli si l'API ne répond pas.
    async function applyBranding() {
      try {
        const data = await fetchPublicConfig();
        if (!data) return;
        if (typeof data.site_name === 'string' && data.site_name) SITE_NAME = data.site_name;
        if (typeof data.copyright_owner === 'string' && data.copyright_owner) COPYRIGHT_OWNER = data.copyright_owner;
        if (typeof data.last_updated === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.last_updated)) LAST_UPDATED = data.last_updated;
        if (typeof data.core_version === 'string' && /^\d+\.\d+\.\d+$/.test(data.core_version)) CORE_VERSION = data.core_version;
        setFooterMeta();
      } catch (_) { /* repli: valeurs de config.js */ }
    }

    // Maintenance annoncée par le serveur (quand la page d'accueil est servie sans passer par PHP) : un avis plein écran
    // remplace le calculateur, avec le lien vers l'outil de la SFMN pris dans la page.
    function showMaintenanceNotice() {
      if (document.getElementById('maintenanceNotice')) return; // déjà affiché par le script de la page d'accueil
      const href = safeHttpUrl(document.querySelector('[data-sfmn-link]')?.href || '') || '';
      const box = document.createElement('div');
      box.id = 'maintenanceNotice';
      box.setAttribute('role', 'alert');
      box.style.cssText = 'position:fixed;inset:0;z-index:9999;display:grid;place-items:center;background:#f5f7fa;color:#1d2733;font:16px/1.5 system-ui,sans-serif;padding:24px;text-align:center';
      const card = document.createElement('div');
      card.style.cssText = 'max-width:560px;padding:28px;background:#fff;border:1px solid #d5dde6;border-radius:12px';
      const title = document.createElement('h1');
      title.textContent = tr('maint.h1', 'Site en maintenance');
      const text = document.createElement('p');
      text.textContent = tr('maint.js1', 'Le site est momentanément en maintenance. Merci de votre compréhension.');
      card.append(title, text);
      if (href) {
        const p = document.createElement('p');
        p.append(tr('maint.js2', 'En attendant, vous pouvez calculer les durées de restriction avec l\u2019outil en ligne de la SFMN : '));
        const a = document.createElement('a');
        a.href = href; a.textContent = tr('maint.link_sfmn', 'accéder à l\u2019outil de la SFMN'); a.target = '_blank'; a.rel = 'noopener noreferrer';
        p.append(a, '.');
        card.append(p);
      }
      box.append(card);
      document.body.append(box);
    }

    async function bootstrap() {
      // Avertissement d'application (texte traduit par le serveur) : seulement pour les langues autres que le français.
      if (LANG !== 'fr' && $('countryNote')) $('countryNote').hidden = false;
      // Le sélecteur de langue garde les réglages de l'adresse (ex. ?isotope=...).
      document.querySelectorAll('[data-lang-link]').forEach((link) => { link.search = window.location.search; });
      setFooterMeta();
      applyBranding();
      try {
        const [config, site] = await Promise.all([fetchConfig(), fetchPublicConfig()]);
        if (config.maintenance) { showMaintenanceNotice(); return; }
        isotopeLabels = (site && site.isotope_labels) || {};
        renderPrintLangs(site);
        isotopes = orderedIsotopes(config, site && site.isotope_order);
        cureOptionsByIsotope = config.cure_options_by_isotope || {};
        isotopeInputs = config.isotope_inputs || {};
        declaredFields = config.fields || [];
        fieldLabels = (site && site.field_labels) || {};
        renderExtraFields();
        applyCommonFieldMeta();
        sfmnCalculatorUrl = config.sfmn_calculator_url || '';
        // Le site public ne propose qu'un calcul : sa configuration ne contient aucun mode. Seule la page de test de
        // l'administration en annonce plusieurs (sélecteur construit alors dynamiquement, voir ensureCalculationModeButtons).
        const availableModes = config.calculation_modes || [];
        selectedCalculationMode = availableModes.length > 1 ? (config.default_calculation_mode || 'local') : null;
        if (availableModes.length > 1) {
          ensureCalculationModeButtons(availableModes);
          $('calculationModeField').hidden = false;
        } else {
          $('calculationModeField').hidden = true;
        }
        renderCalculationModeSelector();
        renderSourceForMode();
        // Lien depuis une fiche d'information : /?isotope=<code> présélectionne le radiopharmaceutique (ignoré si le code est inconnu).
        const requestedIsotope = new URLSearchParams(window.location.search).get('isotope');
        const requested = isotopes.some((iso) => iso.api_code === requestedIsotope) ? requestedIsotope : null;
        populateIsotopes(requested || config.default_isotope_code || isotopes[0]?.api_code);
        syncUiForSelectedIsotope();
        bindEvents();
      } catch (error) {
        $('errorBox').style.display = 'block';
        $('errorBox').innerHTML = `<strong>${escapeHtml(tr('err.unavail', 'Service temporairement indisponible. - Veuillez réessayer dans quelques minutes.').split(' - ')[0])}</strong><br>- ${escapeHtml(tr('err.unavail', 'Service temporairement indisponible. - Veuillez réessayer dans quelques minutes.').split(' - ').slice(1).join(' - '))}`;
      }
    }

    // Langues proposées par le serveur pour la page imprimable (hors la langue de la page) : un bouton par langue, à côté de « version imprimable ».
    let printLangList = [];
    function showPrintLangs(visible) {
      const box = $('printLangs');
      if (box) box.hidden = !(visible && printLangList.length);
    }
    function renderPrintLangs(site) {
      const box = $('printLangs');
      if (!box) return;
      printLangList = ((site && site.languages && site.languages.print) || []).filter((l) => l.code !== LANG);
      const holder = $('printLangBtns');
      holder.textContent = '';
      printLangList.forEach((l) => {
        const b = document.createElement('button');
        const label = l.label || l.name;
        b.type = 'button'; b.title = label; b.setAttribute('aria-label', label);
        if (l.flag) b.insertAdjacentHTML('beforeend', l.flag); // drapeau fourni par le serveur (SVG fixe)
        const code = document.createElement('span'); code.textContent = l.code.toUpperCase(); b.appendChild(code);
        b.addEventListener('click', () => openPrintableVersion(l.code));
        holder.appendChild(b);
      });
      showPrintLangs(!!lastResult);
    }

    function openPrintableVersion(docLang) {
      if (!lastResult) return;
      const payload = {
        generated_at: new Date().toISOString(),
        lang: LANG,
        request: buildPayload(), // pour retraduire le résultat dans une autre langue sur la page imprimable
        form: {
          isotope_label: $('isotope').selectedOptions[0]?.textContent || '',
          dose_rate: $('doseRate').value,
          patient_size_cm: $('patientSize').value,
          benign_activity_mbq: $('benignActivityMbq').value,
          benign_fixation_pct: $('benignFixation').value,
          user_period_days: $('userPeriodDays').value,
          user_hours_1: $('userHours1').value,
          user_distance_1: $('userDistance1').value,
          user_hours_2: $('userHours2').value,
          user_limit: $('userLimit').value,
          cure_count: selectedCureCount
        },
        result: lastResult
      };
      localStorage.setItem('radioprotection_print_payload', JSON.stringify(payload));
      window.open('/print' + (typeof docLang === 'string' ? `?lang=${encodeURIComponent(docLang)}` : ''), '_blank');
    }

    function openExplanatoryVersion() {
      if (!lastResult) return;
      const payload = {
        generated_at: new Date().toISOString(),
        form: {
          isotope_label: $('isotope').selectedOptions[0]?.textContent || '',
          dose_rate: $('doseRate').value,
          patient_size_cm: $('patientSize').value,
          benign_activity_mbq: $('benignActivityMbq').value,
          benign_fixation_pct: $('benignFixation').value,
          user_period_days: $('userPeriodDays').value,
          user_hours_1: $('userHours1').value,
          user_distance_1: $('userDistance1').value,
          user_hours_2: $('userHours2').value,
          user_limit: $('userLimit').value,
          cure_count: selectedCureCount
        },
        result: lastResult
      };
      localStorage.setItem('radioprotection_explain_payload', JSON.stringify(payload));
      window.open('/explain', '_blank');
    }

    $('printBtn').addEventListener('click', () => openPrintableVersion());
    const explainBtn = $('explainBtn');
    if (explainBtn) explainBtn.addEventListener('click', openExplanatoryVersion);

    bootstrap().catch((error) => {
      $('errorBox').style.display = 'block';
      $('errorBox').innerHTML = `<strong>${escapeHtml(tr('err.init', 'Initialisation impossible :'))}</strong><br>- ${escapeHtml(error.message)}`;
    });
