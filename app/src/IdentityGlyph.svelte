<script lang="ts">
 import {identityGlyph} from './lib/identity-glyph';
 let {tag,size=24}:{tag:string;size?:number}=$props();
 const glyph=$derived(identityGlyph(tag));
</script>

<svg class="identity-glyph" data-identity-glyph={tag} data-glyph-family={glyph.family} viewBox="0 0 32 32" width={size} height={size} aria-hidden="true" focusable="false" style:color={glyph.accent}>
 <circle class="orbit-guide" cx="16" cy="16" r="12.5"/>
 <g transform={`rotate(${glyph.rotation} 16 16)`}>
  {#if glyph.family===0}
   <path class="facet" d="M21 5.5A11.2 11.2 0 1 0 26.1 21 9.2 9.2 0 0 1 21 5.5Z"/>
   <path d="m20 11 1.3 3.7L25 16l-3.7 1.3L20 21l-1.3-3.7L15 16l3.7-1.3Z"/>
  {:else if glyph.family===1}
   <path class="facet" d="M16 4.5 25 14l-9 13.5L7 14Z"/>
   <path d="m16 4.5-3.3 10L16 27.5l3.3-13ZM7 14l5.7.5h6.6L25 14"/>
   <circle cx="16" cy="14.5" r="1.5" class="star"/>
  {:else if glyph.family===2}
   <ellipse cx="16" cy="16" rx="11.2" ry="4.8" transform="rotate(-35 16 16)"/>
   <ellipse cx="16" cy="16" rx="11.2" ry="4.8" transform="rotate(35 16 16)"/>
   <circle cx="16" cy="16" r="3.1" class="facet"/><circle cx="25" cy="10" r="1.5" class="star"/>
  {:else if glyph.family===3}
   <path class="facet" d="M16 6c-8-6-14 7-5 10-9 3-3 16 5 10 8 6 14-7 5-10 9-3 3-16-5-10Z"/>
   <path d="m16 8 0 16M8.5 16h15"/><circle cx="16" cy="16" r="2" class="star"/>
  {:else if glyph.family===4}
   <path d="M8 23.5c-4-10 4-19 12-16M24 8.5c4 10-4 19-12 16"/>
   <path class="facet" d="m16 8 2.2 5.8L24 16l-5.8 2.2L16 24l-2.2-5.8L8 16l5.8-2.2Z"/>
   <circle cx="7.5" cy="7" r="1.3" class="star"/><circle cx="24.5" cy="25" r="1" class="star"/>
  {:else}
   <path d={glyph.path}/>
   {#each glyph.points as point,i (i)}<circle class="star" cx={point.x} cy={point.y} r={point.r}/>{/each}
   <path class="constellation-arc" d="M7 22a11 11 0 0 0 18-12"/>
  {/if}
 </g>
 <circle class="star highlight" cx="6.5" cy="11" r=".85"/>
</svg>

<style>
 .identity-glyph{position:static;display:block;flex:none;overflow:visible;fill:none;stroke:currentColor;stroke-width:1.35;stroke-linecap:round;stroke-linejoin:round;filter:drop-shadow(0 0 3px currentColor);pointer-events:none}
 .orbit-guide{stroke-width:.65;stroke-dasharray:1 4.4;opacity:.35}.facet{fill:currentColor;fill-opacity:.1}.star{fill:currentColor;stroke:none}.highlight{fill:#fff5ff;opacity:.95}.constellation-arc{opacity:.45;stroke-width:.75}
</style>
