import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AiPhotoCheck, describeAssessment } from '../src/components/Community/AiPhotoCheck';

describe('Batch 7E: AI photo check UI', () => {
  it('renders nothing until the server says the feature is available (and so never pre-consents)', () => {
    const html = renderToStaticMarkup(React.createElement(AiPhotoCheck, { photo: 'data:image/png;base64,AAAA', category: 'broken_lamp', description: '' }));
    expect(html).toBe('');
  });

  it('describes results in plain, hedged words', () => {
    expect(describeAssessment({ matches_report: true, lighting: 'dark', visible_issue: 'Unlit pole', confidence: 0.9 }))
      .toBe('The photo seems to show the reported problem; the scene looks dark (AI is fairly confident). Unlit pole');
    expect(describeAssessment({ matches_report: null, lighting: 'unclear', visible_issue: '', confidence: 0.1 }))
      .toBe('It is unclear whether the photo shows the reported problem; lighting is unclear (AI is not confident).');
  });

  it('no AI provider is called from the browser', async () => {
    const fs = await import('fs');
    const src = fs.readFileSync('src/components/Community/AiPhotoCheck.tsx', 'utf-8');
    expect(src).not.toMatch(/googleapis|x-goog-api-key|GEMINI_API_KEY/);
  });
});
