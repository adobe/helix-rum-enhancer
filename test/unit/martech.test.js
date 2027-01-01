/*
 * Copyright 2026 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

/* eslint-env mocha */

import { expect } from '@esm-bundle/chai';
import addMartechTracking from '../../plugins/martech.js';

describe('test martech', () => {
  const { href } = window.location;

  const track = (search) => {
    window.history.replaceState({}, '', `${window.location.pathname}${search}`);
    const calls = [];
    addMartechTracking({ sampleRUM: (checkpoint, data) => calls.push({ checkpoint, ...data }) });
    return calls;
  };

  afterEach(() => {
    window.history.replaceState({}, '', href);
  });

  it('googsrc=ai-uk sends one utm checkpoint', () => {
    expect(track('?googsrc=ai-uk')).to.deep.equal([
      { checkpoint: 'utm', source: 'googsrc', target: 'ai-uk' },
    ]);
  });

  it('googsrc=ai-uk is found next to other parameters', () => {
    expect(track('?a=b&googsrc=ai-uk')).to.deep.equal([
      { checkpoint: 'utm', source: 'googsrc', target: 'ai-uk' },
    ]);
  });

  it('other googsrc values send nothing', () => {
    ['foo', '', 'jane@example.com', 'AI-UK', 'ai-gbr', 'ai-uk-jane', 'x-ai-uk', 'ai-uk\n'].forEach((value) => {
      expect(track(`?googsrc=${encodeURIComponent(value)}`), JSON.stringify(value)).to.deep.equal([]);
    });
  });

  it('utm, paid and email checkpoints are unchanged by googsrc', () => {
    const search = '?utm_source=google&utm_medium=cpc&utm_id=1&utm_term=jane&gclid=123&mc_cid=456';
    const expected = [
      { checkpoint: 'paid', source: 'google', target: 'gclid' },
      { checkpoint: 'email', source: 'mailchimp', target: 'mc_cid' },
      { checkpoint: 'utm', source: 'utm_source', target: 'google' },
      { checkpoint: 'utm', source: 'utm_medium', target: 'cpc' },
    ];
    expect(track(search)).to.deep.equal(expected);
    expect(track(`${search}&googsrc=ai-uk`)).to.deep.equal([
      ...expected,
      { checkpoint: 'utm', source: 'googsrc', target: 'ai-uk' },
    ]);
  });
});
