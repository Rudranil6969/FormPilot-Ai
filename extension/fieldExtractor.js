(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.FormPilotFieldExtractor = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const ALLOWED_TYPES = new Set([
    'text',
    'textarea',
    'email',
    'number',
    'date',
    'radio',
    'checkbox',
    'select',
    'other'
  ]);

  const SENSITIVE_AUTOCOMPLETE = new Set([
    'current-password',
    'new-password',
    'one-time-code',
    'cc-name',
    'cc-given-name',
    'cc-additional-name',
    'cc-family-name',
    'cc-number',
    'cc-exp',
    'cc-exp-month',
    'cc-exp-year',
    'cc-csc',
    'cc-type'
  ]);

  const SENSITIVE_PATTERNS = [
    // Passwords / passcodes
    /\b(password|passcode|passphrase|user\s*pin|atm\s*pin|security\s*pin|secret\s*key)\b/i,
    // Payment cards / banking
    /\b(card\s*number|credit\s*card|debit\s*card|cvv|cvc|csc|card\s*security\s*code|expir(y|ation)\s*date|iban|routing\s*number|bank\s*account)\b/i,
    // OTP / verification codes
    /\b(otp|one[- ]time[- ]?(password|passcode|code)|2fa|mfa\s*code|totp)\b/i,
    // Government IDs
    /\b(ssn|social\s*security|passport(\s*number)?|driver'?s?\s*licen[cs]e|national\s*id|tax\s*id|tin\b|ein\b|aadhaar|aadhar|pan\s*card|gov(ernment)?\s*id)\b/i
  ];

  function normalizeText(value) {
    if (typeof value !== 'string') return '';
    return value.replace(/\s+/g, ' ').trim();
  }

  function stripRequiredMarker(label) {
    const cleaned = normalizeText(label)
      .replace(/\s*\*\s*$/, '')
      .replace(/\s*\(required\)\s*$/i, '')
      .trim();
    return cleaned;
  }

  function hasRequiredMarker(text) {
    return /\*\s*$/.test(normalizeText(text)) || /\brequired\b/i.test(normalizeText(text));
  }

  function isElementHidden(el) {
    if (!el) return true;
    const tag = (el.tagName || '').toLowerCase();
    if (tag === 'input' && (el.getAttribute('type') || '').toLowerCase() === 'hidden') {
      return true;
    }
    if (el.hasAttribute && el.hasAttribute('hidden')) {
      return true;
    }
    if (el.getAttribute && el.getAttribute('aria-hidden') === 'true') {
      return true;
    }
    if (el.style && (el.style.display === 'none' || el.style.visibility === 'hidden')) {
      return true;
    }
    return false;
  }

  function getDoc(root) {
    if (!root) return null;
    return root.ownerDocument || (root.nodeType === 9 ? root : null);
  }

  function resolveIdRefsText(root, attrValue) {
    const doc = getDoc(root);
    if (!doc || !attrValue) return '';
    const parts = attrValue
      .split(/\s+/)
      .map((id) => doc.getElementById(id))
      .filter(Boolean)
      .map((node) => normalizeText(node.textContent || ''))
      .filter(Boolean);
    return parts.join(' ');
  }

  function resolveByIdExcludingAlerts(root, attrValue) {
    const doc = getDoc(root);
    if (!doc || !attrValue) return { instructions: '', error: '' };
    const instructions = [];
    const errors = [];

    for (const id of attrValue.split(/\s+/)) {
      if (!id) continue;
      const node = doc.getElementById(id);
      if (!node) continue;
      const text = normalizeText(node.textContent || '');
      if (!text) continue;
      const role = (node.getAttribute && node.getAttribute('role')) || '';
      const cls = (node.className && String(node.className)) || '';
      if (role === 'alert' || /\b(error|invalid)\b/i.test(cls)) {
        errors.push(text);
      } else {
        instructions.push(text);
      }
    }

    return {
      instructions: instructions.join(' '),
      error: errors.join(' ')
    };
  }

  function isSensitiveMetadata({ typeAttr, autocompleteAttr, nameAttr, idAttr, label, placeholder, hidden }) {
    if (hidden) return true;

    const loweredType = (typeAttr || '').toLowerCase();
    if (loweredType === 'password' || loweredType === 'hidden') {
      return true;
    }

    if (autocompleteAttr) {
      const tokens = autocompleteAttr.toLowerCase().split(/\s+/);
      if (tokens.some((token) => SENSITIVE_AUTOCOMPLETE.has(token))) {
        return true;
      }
    }

    const combined = [nameAttr, idAttr, label, placeholder].filter(Boolean).join(' ');
    return SENSITIVE_PATTERNS.some((pattern) => pattern.test(combined));
  }

  function mapInputType(el) {
    const tag = (el.tagName || '').toLowerCase();
    if (tag === 'textarea') return 'textarea';
    if (tag === 'select') return 'select';
    if (tag !== 'input') {
      const role = (el.getAttribute && el.getAttribute('role')) || '';
      if (role === 'radiogroup' || role === 'radio') return 'radio';
      if (role === 'checkbox') return 'checkbox';
      if (role === 'listbox') return 'select';
      if (role === 'textbox') {
        return el.getAttribute('aria-multiline') === 'true' ? 'textarea' : 'text';
      }
      return 'other';
    }

    const raw = (el.getAttribute('type') || 'text').toLowerCase();
    if (raw === 'text' || raw === 'search' || raw === 'tel' || raw === 'url') return 'text';
    if (raw === 'email') return 'email';
    if (raw === 'number' || raw === 'range') return 'number';
    if (raw === 'date' || raw === 'datetime-local' || raw === 'month' || raw === 'time') return 'date';
    if (raw === 'radio') return 'radio';
    if (raw === 'checkbox') return 'checkbox';
    if (raw === 'submit' || raw === 'button' || raw === 'reset' || raw === 'image' || raw === 'file') {
      return 'other';
    }
    return ALLOWED_TYPES.has(raw) ? raw : 'other';
  }

  function isButtonLikeInput(el) {
    if (!el || (el.tagName || '').toLowerCase() !== 'input') return false;
    const raw = (el.getAttribute('type') || 'text').toLowerCase();
    return raw === 'submit' || raw === 'button' || raw === 'reset' || raw === 'image';
  }

  function makeFieldId(prefix, label, index, explicitId) {
    if (explicitId) return explicitId;
    const slug = normalizeText(label)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32);
    return `${prefix}-${slug || 'field'}-${index}`;
  }

  function extractNativeLabel(el, root) {
    const doc = getDoc(root);
    const id = el.getAttribute && el.getAttribute('id');

    if (id && doc) {
      const labels = doc.querySelectorAll('label[for]');
      for (const lbl of labels) {
        if (lbl.getAttribute('for') === id) {
          const text = normalizeText(lbl.textContent || '');
          if (text) return text;
        }
      }
    }

    const parentLabel = el.closest ? el.closest('label') : null;
    if (parentLabel) {
      const cloneText = getLabelTextWithoutControl(parentLabel);
      if (cloneText) return cloneText;
    }

    const labelledBy = el.getAttribute && el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const text = resolveIdRefsText(root, labelledBy);
      if (text) return text;
    }

    const ariaLabel = el.getAttribute && el.getAttribute('aria-label');
    if (ariaLabel) return normalizeText(ariaLabel);

    const placeholder = el.getAttribute && el.getAttribute('placeholder');
    if (placeholder) return normalizeText(placeholder);

    const name = el.getAttribute && el.getAttribute('name');
    if (name) return normalizeText(name);

    return '';
  }

  function getLabelTextWithoutControl(labelEl) {
    if (!labelEl) return '';
    // Collect text nodes or span text directly inside label excluding input/select/textarea text
    const parts = [];
    for (const child of labelEl.childNodes || []) {
      if (child.nodeType === 3) {
        parts.push(child.textContent || '');
      } else if (child.nodeType === 1) {
        const tag = (child.tagName || '').toLowerCase();
        if (tag !== 'input' && tag !== 'select' && tag !== 'textarea') {
          parts.push(child.textContent || '');
        }
      }
    }
    return normalizeText(parts.join(' '));
  }

  function findNearbyHintAndError(el, root) {
    const describedBy = el.getAttribute && el.getAttribute('aria-describedby');
    const resolved = resolveByIdExcludingAlerts(root, describedBy);
    let instructions = resolved.instructions;
    let error = resolved.error;

    const errMsgId = el.getAttribute && el.getAttribute('aria-errormessage');
    if (errMsgId) {
      const errText = resolveIdRefsText(root, errMsgId);
      if (errText) error = normalizeText([error, errText].filter(Boolean).join(' '));
    }

    const container =
      (el.closest && el.closest('[data-field-group], .field, .form-group, .question, fieldset')) ||
      el.parentElement;

    if (container) {
      if (!instructions) {
        const hintEl = container.querySelector(
          '.hint, .help, .help-text, .instructions, .description, [data-role="instructions"], small'
        );
        if (hintEl && hintEl !== el && !hintEl.contains(el)) {
          instructions = normalizeText(hintEl.textContent || '');
        }
      }
      if (!error) {
        const errEl = container.querySelector('[role="alert"], .error, .error-message, .invalid-feedback');
        if (errEl) {
          error = normalizeText(errEl.textContent || '');
        }
      }
    }

    return { instructions, error };
  }

  function extractGoogleFormQuestion(itemEl, index, root) {
    const heading = itemEl.querySelector('[role="heading"]');
    if (!heading) return null;

    const rawHeadingText = normalizeText(heading.textContent || '');
    const label = stripRequiredMarker(rawHeadingText);
    if (!label) return null;

    const radios = Array.from(itemEl.querySelectorAll('[role="radio"]'));
    const checkboxes = Array.from(itemEl.querySelectorAll('[role="checkbox"]'));
    const listbox = itemEl.querySelector('[role="listbox"]');
    const textarea = itemEl.querySelector('textarea');
    const roleTextbox = itemEl.querySelector('[role="textbox"]');
    const inputs = Array.from(itemEl.querySelectorAll('input')).filter((el) => !isButtonLikeInput(el));
    const visibleInputs = inputs.filter((el) => !isElementHidden(el));

    // Identify control type
    let type = 'other';
    let primaryControl = null;
    let options = [];

    if (radios.length > 0) {
      type = 'radio';
      primaryControl = itemEl.querySelector('[role="radiogroup"]') || radios[0];
      options = radios
        .map((r) => normalizeText(r.getAttribute('aria-label') || r.getAttribute('data-value') || r.textContent || ''))
        .filter(Boolean);
    } else if (checkboxes.length > 0) {
      type = 'checkbox';
      primaryControl = checkboxes[0];
      options = checkboxes
        .map((c) => normalizeText(c.getAttribute('aria-label') || c.getAttribute('data-answer-value') || c.textContent || ''))
        .filter(Boolean);
    } else if (listbox) {
      type = 'select';
      primaryControl = listbox;
      options = Array.from(listbox.querySelectorAll('[role="option"]'))
        .filter((opt) => {
          const disabled = opt.getAttribute('aria-disabled') === 'true';
          const dataVal = opt.getAttribute('data-value');
          const text = normalizeText(opt.textContent || '');
          if (disabled && dataVal === '') return false;
          if (dataVal === '' && /^choose$/i.test(text)) return false;
          return Boolean(text);
        })
        .map((opt) => normalizeText(opt.getAttribute('data-value') || opt.textContent || ''));
    } else if (textarea) {
      type = 'textarea';
      primaryControl = textarea;
    } else if (visibleInputs.length > 0) {
      primaryControl = visibleInputs[0];
      type = mapInputType(primaryControl);
    } else if (roleTextbox) {
      primaryControl = roleTextbox;
      type = mapInputType(roleTextbox);
    } else if (inputs.length > 0 && inputs.every((el) => isElementHidden(el))) {
      // Only hidden inputs in this item -> exclude as sensitive/hidden
      return {
        excluded: true,
        containedControls: inputs
      };
    }

    const requiredAttr =
      (primaryControl && primaryControl.getAttribute && primaryControl.getAttribute('aria-required') === 'true') ||
      (primaryControl && primaryControl.hasAttribute && primaryControl.hasAttribute('required')) ||
      Boolean(itemEl.querySelector('[aria-label*="Required" i]')) ||
      hasRequiredMarker(rawHeadingText);

    const placeholder =
      (primaryControl && primaryControl.getAttribute && normalizeText(primaryControl.getAttribute('placeholder') || '')) ||
      '';

    const controlForMetadata = primaryControl || itemEl;
    const describedBy =
      (controlForMetadata.getAttribute && controlForMetadata.getAttribute('aria-describedby')) ||
      itemEl.getAttribute('aria-describedby') ||
      '';
    const described = resolveByIdExcludingAlerts(root, describedBy);

    let instructions = described.instructions;
    if (!instructions) {
      const descEl = itemEl.querySelector('[data-role="instructions"], .description, .help-text');
      if (descEl && !heading.contains(descEl)) {
        instructions = normalizeText(descEl.textContent || '');
      }
    }

    let error = described.error;
    if (!error) {
      const alertEl = itemEl.querySelector('[role="alert"]');
      if (alertEl) {
        error = normalizeText(alertEl.textContent || '');
      }
    }

    const sensitive = isSensitiveMetadata({
      typeAttr: primaryControl && primaryControl.getAttribute && primaryControl.getAttribute('type'),
      autocompleteAttr:
        primaryControl && primaryControl.getAttribute && primaryControl.getAttribute('autocomplete'),
      nameAttr: primaryControl && primaryControl.getAttribute && primaryControl.getAttribute('name'),
      idAttr: primaryControl && primaryControl.getAttribute && primaryControl.getAttribute('id'),
      label,
      placeholder,
      hidden: primaryControl ? isElementHidden(primaryControl) : false
    });

    const containedControls = [
      ...inputs,
      ...(textarea ? [textarea] : []),
      ...radios,
      ...checkboxes,
      ...(listbox ? [listbox] : [])
    ];

    if (sensitive) {
      return {
        excluded: true,
        containedControls
      };
    }

    const explicitId =
      itemEl.getAttribute('data-item-id') ||
      (primaryControl && primaryControl.getAttribute && primaryControl.getAttribute('id')) ||
      (primaryControl && primaryControl.getAttribute && primaryControl.getAttribute('name')) ||
      '';

    return {
      excluded: false,
      containedControls,
      controlElement: primaryControl || itemEl,
      field: {
        fieldId: makeFieldId('gf', label, index, explicitId),
        type,
        label,
        placeholder,
        instructions,
        error,
        required: Boolean(requiredAttr),
        options,
        sensitive: false
      }
    };
  }

  function extractFields(root, { includeMap = false } = {}) {
    if (!root || !root.querySelectorAll) {
      return includeMap ? { fields: [], elementByFieldId: new Map() } : [];
    }

    const fields = [];
    const elementByFieldId = new Map();
    const seenControls = new Set();
    let index = 0;

    // 1. Google Forms / ARIA listitem question containers
    const listItems = Array.from(root.querySelectorAll('[role="listitem"]'));
    for (const item of listItems) {
      if (!item.querySelector('[role="heading"]')) continue;
      const extracted = extractGoogleFormQuestion(item, index, root);
      if (!extracted) continue;
      for (const ctrl of extracted.containedControls) {
        seenControls.add(ctrl);
      }
      if (!extracted.excluded && extracted.field) {
        fields.push(extracted.field);
        elementByFieldId.set(extracted.field.fieldId, extracted.controlElement);
        index += 1;
      }
    }

    // 2. Standard HTML form controls not already handled inside listitem questions
    const nativeControls = Array.from(root.querySelectorAll('input, textarea, select'));
    const groupedNativeNames = new Set();

    for (const el of nativeControls) {
      if (seenControls.has(el)) continue;
      if (isButtonLikeInput(el)) continue;

      const rawType = (el.getAttribute('type') || '').toLowerCase();
      const nameAttr = el.getAttribute('name') || '';

      // Group native radio/checkbox inputs sharing a name
      if ((rawType === 'radio' || rawType === 'checkbox') && nameAttr) {
        const groupKey = `${rawType}:${nameAttr}`;
        if (groupedNativeNames.has(groupKey)) continue;

        const sameGroup = nativeControls.filter(
          (candidate) =>
            !seenControls.has(candidate) &&
            (candidate.getAttribute('type') || '').toLowerCase() === rawType &&
            (candidate.getAttribute('name') || '') === nameAttr
        );

        if (sameGroup.length > 1 || rawType === 'radio') {
          groupedNativeNames.add(groupKey);
          sameGroup.forEach((member) => seenControls.add(member));

          const fieldset = el.closest ? el.closest('fieldset') : null;
          const legend = fieldset ? fieldset.querySelector('legend') : null;
          const groupLabelRaw =
            (legend && normalizeText(legend.textContent || '')) ||
            (fieldset && normalizeText(fieldset.getAttribute('aria-label') || '')) ||
            normalizeText(nameAttr);
          const groupLabel = stripRequiredMarker(groupLabelRaw);

          const options = sameGroup
            .map((member) => extractNativeLabel(member, root))
            .filter(Boolean);

          const anySensitive = sameGroup.some((member) =>
            isSensitiveMetadata({
              typeAttr: rawType,
              autocompleteAttr: member.getAttribute('autocomplete'),
              nameAttr,
              idAttr: member.getAttribute('id'),
              label: groupLabel,
              placeholder: '',
              hidden: isElementHidden(member)
            })
          );

          if (anySensitive) continue;

          const { instructions, error } = findNearbyHintAndError(fieldset || el, root);
          const required = sameGroup.some(
            (member) => member.hasAttribute('required') || member.getAttribute('aria-required') === 'true'
          );
          const fieldId = makeFieldId('field', groupLabel, index, nameAttr);

          fields.push({
            fieldId,
            type: rawType,
            label: groupLabel,
            placeholder: '',
            instructions,
            error,
            required,
            options,
            sensitive: false
          });
          elementByFieldId.set(fieldId, el);
          index += 1;
          continue;
        }
      }

      seenControls.add(el);

      const rawLabel = extractNativeLabel(el, root);
      const label = stripRequiredMarker(rawLabel);
      const placeholder = normalizeText(el.getAttribute('placeholder') || '');
      const hidden = isElementHidden(el);

      const sensitive = isSensitiveMetadata({
        typeAttr: rawType || (el.tagName || '').toLowerCase(),
        autocompleteAttr: el.getAttribute('autocomplete'),
        nameAttr,
        idAttr: el.getAttribute('id'),
        label,
        placeholder,
        hidden
      });

      if (sensitive) {
        continue;
      }

      const type = mapInputType(el);
      const { instructions, error } = findNearbyHintAndError(el, root);
      const required =
        el.hasAttribute('required') ||
        el.getAttribute('aria-required') === 'true' ||
        hasRequiredMarker(rawLabel);

      let options = [];
      if (type === 'select') {
        options = Array.from(el.querySelectorAll('option'))
          .filter((opt) => !(opt.disabled && opt.value === ''))
          .map((opt) => normalizeText(opt.textContent || opt.value || ''))
          .filter((text) => text && !/^select\b|^choose\b/i.test(text));
      }

      const explicitId = el.getAttribute('id') || nameAttr || '';
      const fieldId = makeFieldId('field', label, index, explicitId);

      fields.push({
        fieldId,
        type,
        label,
        placeholder,
        instructions,
        error,
        required,
        options,
        sensitive: false
      });
      elementByFieldId.set(fieldId, el);
      index += 1;
    }

    return includeMap ? { fields, elementByFieldId } : fields;
  }

  function readSafeFieldValue(el, field) {
    if (!el || !field || field.sensitive) return null;
    if (isElementHidden(el)) return null;
    const rawType = (el.getAttribute && el.getAttribute('type') || '').toLowerCase();
    if (rawType === 'password' || rawType === 'hidden') return null;

    if (typeof el.value === 'string') {
      return el.value;
    }
    const role = el.getAttribute && el.getAttribute('role');
    if (role === 'textbox') {
      return normalizeText(el.textContent || '');
    }
    return null;
  }

  return {
    extractFields,
    isSensitiveMetadata,
    readSafeFieldValue
  };
});
