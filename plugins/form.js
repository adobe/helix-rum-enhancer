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

export const getSubmitType = (el) => {
  if (!el || el.tagName !== 'FORM') {
    return undefined;
  }
  if (el.getAttribute('role') === 'search'
    || el.querySelector('input[type="search"], input[role="searchbox"]')) {
    return 'search';
  }
  const pwCount = el.querySelectorAll('input[type="password"]').length;
  return (pwCount === 1 && 'login') || (pwCount > 1 && 'signup') || 'formsubmit';
};

let rootMo = null;

// A form can be found more than once: it is moved, added again, or its block is loaded
// after the form was added. Its listeners stay with it, so it must get them only once.
const trackedForms = new WeakSet();

export default function addFormTracking({
  createMO,
  sampleRUM, sourceSelector, targetSelector, context, getIntersectionObserver,
}) {
  // Track existing forms

  function trackForm(form) {
    if (trackedForms.has(form)) {
      return;
    }
    trackedForms.add(form);

    let submitted = false;
    // Each field's error is reported once, however often a failed submit is retried.
    // Keyed by element: source selectors aren't unique (two inputs without an id share one).
    const reportedErrors = new WeakMap();
    const checkSubmit = () => {
      // Check for form validation errors before counting the submission
      const invalidFields = form.querySelectorAll(':invalid, .mktoInvalid');
      // Send error checkpoints for each invalid field
      invalidFields.forEach((field) => {
        if (field && field.validity) {
          const prototype = Object.getPrototypeOf(field.validity);
          const errorType = prototype
            ? Object.keys(Object.getOwnPropertyDescriptors(prototype))
              .filter((key) => key !== 'valid' && key !== 'constructor' && !key.startsWith('Symbol'))
              .find((key) => field.validity[key]) || 'custom'
            : 'custom';

          const reported = reportedErrors.get(field) || new Set();
          if (!reported.has(errorType)) {
            reported.add(errorType);
            reportedErrors.set(field, reported);
            sampleRUM('error', {
              target: errorType,
              source: sourceSelector(field),
            });
          }
        }
      });
      // Only send formsubmit event if there are no validation errors
      if (invalidFields.length === 0) {
        submitted = true;
        sampleRUM(getSubmitType(form), {
          target: targetSelector(form),
          source: sourceSelector(form),
        });
      }
    };
    // Not `once`: a `novalidate` form (e.g. Marketo) fires `submit` on a failed attempt
    // too, and the successful retry must still be counted. Count one submission per form.
    form.addEventListener('submit', () => {
      if (submitted) {
        return;
      }
      if (form.classList.contains('mktoForm')) {
        // Marketo validates (and sets .mktoInvalid) in its own submit handler, which may
        // be registered after this one. Check once the event has been dispatched to all
        // handlers. Marketo submits via XHR, so the page is still there.
        setTimeout(checkSubmit, 0);
      } else {
        checkSubmit();
      }
    });

    getIntersectionObserver('viewblock').observe(form);
    let lastSource;
    form.addEventListener('change', (e) => {
      if (e.target.checkVisibility && e.target.checkVisibility()) {
        const source = sourceSelector(e.target);
        if (source !== lastSource) {
          sampleRUM('fill', { source });
          lastSource = source;
        }
      }
    });
    // Focus counts as a click, so that reaching a field by keyboard or script is seen as
    // interaction. When the mouse moves the focus, the click event is already counted.
    let clicked;
    const setClicked = (el) => {
      clicked = el;
      // the browser moves the focus in the same task, later focus has another cause
      setTimeout(() => {
        clicked = null;
      }, 0);
    };
    form.addEventListener('mousedown', (e) => {
      // other buttons focus the field, but don't send a click event
      if (e.button === 0) {
        setClicked(e.target);
      }
    });
    form.addEventListener('click', (e) => {
      // a label focuses its field on click, before or after the browser clicks the field
      const { control } = e.target.closest('label') || {};
      if (control) {
        setClicked(control);
      }
    });
    form.addEventListener('focusin', (e) => {
      if (clicked && e.target.contains(clicked)) {
        return;
      }
      if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(e.target.tagName)
        || e.target.getAttribute('contenteditable') === 'true') {
        sampleRUM('click', { source: sourceSelector(e.target) });
      }
    });
  }

  context.querySelectorAll('form').forEach((form) => {
    trackForm(form);
  });

  // Create mutation observer to track dynamically added forms
  if (!rootMo) {
    rootMo = createMO((mutationList) => {
      mutationList.forEach((mutation) => {
        mutation.addedNodes.forEach((node) => {
          if (node.tagName === 'FORM') {
            trackForm(node);
          }
          // text nodes do not have a querySelectorAll method
          if (node.querySelectorAll) {
            node.querySelectorAll('form').forEach((form) => trackForm(form));
          }
        });
      });
    });

    // Start observing the document for form additions
    rootMo.observe(document.body, {
      childList: true,
      attributes: false,
      subtree: true,
    });
  }
}
