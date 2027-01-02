/*
 * Copyright 2024 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */
const getSubmitType = el => {
  if (!el || el.tagName !== 'FORM') {
    return undefined;
  }
  if (el.getAttribute('role') === 'search' || el.querySelector('input[type="search"], input[role="searchbox"]')) {
    return 'search';
  }
  const pwCount = el.querySelectorAll('input[type="password"]').length;
  return pwCount === 1 && 'login' || pwCount > 1 && 'signup' || 'formsubmit';
};
let rootMo = null;
const trackedForms = new WeakSet();
function addFormTracking({
  createMO,
  sampleRUM,
  sourceSelector,
  targetSelector,
  context,
  getIntersectionObserver
}) {
  function trackForm(form) {
    if (trackedForms.has(form)) {
      return;
    }
    trackedForms.add(form);
    let submitted = false;
    const reportedErrors = new WeakMap();
    const checkSubmit = () => {
      const invalidFields = form.querySelectorAll(':invalid, .mktoInvalid');
      invalidFields.forEach(field => {
        if (field && field.validity) {
          const prototype = Object.getPrototypeOf(field.validity);
          const errorType = prototype ? Object.keys(Object.getOwnPropertyDescriptors(prototype)).filter(key => key !== 'valid' && key !== 'constructor' && !key.startsWith('Symbol')).find(key => field.validity[key]) || 'custom' : 'custom';
          const reported = reportedErrors.get(field) || new Set();
          if (!reported.has(errorType)) {
            reported.add(errorType);
            reportedErrors.set(field, reported);
            sampleRUM('error', {
              target: errorType,
              source: sourceSelector(field)
            });
          }
        }
      });
      if (invalidFields.length === 0) {
        submitted = true;
        sampleRUM(getSubmitType(form), {
          target: targetSelector(form),
          source: sourceSelector(form)
        });
      }
    };
    form.addEventListener('submit', () => {
      if (submitted) {
        return;
      }
      if (form.classList.contains('mktoForm')) {
        setTimeout(checkSubmit, 0);
      } else {
        checkSubmit();
      }
    });
    getIntersectionObserver('viewblock').observe(form);
    let lastSource;
    form.addEventListener('change', e => {
      if (e.target.checkVisibility && e.target.checkVisibility()) {
        const source = sourceSelector(e.target);
        if (source !== lastSource) {
          sampleRUM('fill', {
            source
          });
          lastSource = source;
        }
      }
    });
    let clicked;
    const setClicked = el => {
      clicked = el;
      setTimeout(() => {
        clicked = null;
      }, 0);
    };
    form.addEventListener('mousedown', e => {
      if (e.button === 0) {
        setClicked(e.target);
      }
    });
    form.addEventListener('click', e => {
      const {
        control
      } = e.target.closest('label') || {};
      if (control) {
        setClicked(control);
      }
    });
    form.addEventListener('focusin', e => {
      if (clicked && e.target.contains(clicked)) {
        return;
      }
      if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(e.target.tagName) || e.target.getAttribute('contenteditable') === 'true') {
        sampleRUM('click', {
          source: sourceSelector(e.target)
        });
      }
    });
  }
  context.querySelectorAll('form').forEach(form => {
    trackForm(form);
  });
  if (!rootMo) {
    rootMo = createMO(mutationList => {
      mutationList.forEach(mutation => {
        mutation.addedNodes.forEach(node => {
          if (node.tagName === 'FORM') {
            trackForm(node);
          }
          if (node.querySelectorAll) {
            node.querySelectorAll('form').forEach(form => trackForm(form));
          }
        });
      });
    });
    rootMo.observe(document.body, {
      childList: true,
      attributes: false,
      subtree: true
    });
  }
}

export { addFormTracking as default, getSubmitType };
