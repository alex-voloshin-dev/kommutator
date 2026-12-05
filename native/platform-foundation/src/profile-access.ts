import type { Descriptor, NativeDirectory, Scope } from './profiles-core.js';

function fail(code: string): never { throw Object.assign(new Error(code), { code }); }
const handles = new WeakMap<ProfileHandle, NativeDirectory>();
const constructionToken = Symbol('verified-profile');

export class ProfileHandle {
  #closed = false;
  readonly descriptor: Descriptor;
  readonly scope: Readonly<Scope>;
  constructor(token: typeof constructionToken, native: NativeDirectory, descriptor: Descriptor, scope: Scope) {
    if (token !== constructionToken) fail('invalid-receiver');
    this.descriptor = Object.freeze(descriptor);
    this.scope = Object.freeze({ ...scope });
    handles.set(this, native);
    Object.freeze(this);
  }
  close(): void {
    if (!(this instanceof ProfileHandle)) fail('invalid-receiver');
    if (this.#closed) return;
    const native = handles.get(this);
    if (!native) fail('invalid-receiver');
    native.close();
    handles.delete(this);
    this.#closed = true;
  }
}
export function nativeProfileFor(profile: ProfileHandle): NativeDirectory {
  if (!(profile instanceof ProfileHandle)) fail('invalid-receiver');
  const native = handles.get(profile);
  if (!native) fail('profile-closed');
  return native;
}

export function createProfileHandle(native: NativeDirectory, descriptor: Descriptor, scope: Scope): ProfileHandle {
  return new ProfileHandle(constructionToken, native, descriptor, scope);
}
