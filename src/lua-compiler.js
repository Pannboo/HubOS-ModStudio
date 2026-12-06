import { LuaFactory } from 'wasmoon';
import wasmUrl from 'wasmoon/dist/glue.wasm?url';

let modulePromise;

export async function luaSyntaxError(source) {
  if (source.includes('\0')) return 'Remove null characters from the Lua source.';
  modulePromise ??= new LuaFactory(wasmUrl).getLuaModule();
  let lua;
  try {
    lua = await modulePromise;
  } catch (error) {
    modulePromise = undefined;
    throw error;
  }
  const state = lua.luaL_newstate();
  if (!state) throw new Error('Could not start the Lua syntax checker.');
  try {
    if (lua.luaL_loadstring(state, source) === 0) return '';
    return lua.lua_tolstring(state, -1, null);
  } finally {
    lua.lua_close(state);
  }
}
