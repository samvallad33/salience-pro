declare const __DESKTOP__: boolean;
declare const __NATIVE__: boolean;
declare const __WEB__: boolean;
declare const __LOCAL_ATLAS__: boolean;
declare module '*.css';
declare module '*.svelte' {
  import type { Component } from 'svelte';
  const component: Component<any>;
  export default component;
}
