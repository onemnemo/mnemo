import { describe, expect, it, vi } from 'vitest';

import { createProofingClient, type ProofingTransport } from './client';

function transport() {
  const json = vi.fn(() => Promise.resolve({}));
  const send = vi.fn(() => Promise.resolve());
  return { json, send, value: { json, send } as unknown as ProofingTransport };
}

describe('the dictionary calls', () => {
  it('sends both files as one multipart post', async () => {
    const { json, value } = transport();
    const aff = new File(['SET UTF-8'], 'nb_NO.aff');
    const dic = new File(['1\nord'], 'nb_NO.dic');

    await createProofingClient(value).importDictionary({ aff, dic });

    const [path, init] = json.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toBe('/proofing/dictionaries');
    expect(init.method).toBe('POST');
    const body = init.body as FormData;
    expect(body).toBeInstanceOf(FormData);
    expect((body.get('aff') as File).name).toBe('nb_NO.aff');
    expect((body.get('dic') as File).name).toBe('nb_NO.dic');
    expect(init.headers).toBeUndefined();
  });

  it('deletes an imported dictionary by id', async () => {
    const { send, value } = transport();
    await createProofingClient(value).removeDictionary('nb-NO');
    expect(send).toHaveBeenCalledWith('/proofing/dictionaries/nb-NO', { method: 'DELETE' });
  });

  it('asks the host to open the system language settings', async () => {
    const { send, value } = transport();
    await createProofingClient(value).openLanguageSettings();
    expect(send).toHaveBeenCalledWith('/app/open-language-settings', { method: 'POST' });
  });
});
