<script lang="ts">
  import type { View } from '../game.svelte';

  const { view }: { view: View } = $props();
</script>

<!--
  The rich clouds are rich in what your stars made, so from when a world can be made, the
  Journal says which of them made what. It is the real order of things, simplified, and it
  names your stars where a star of yours did it.
-->
{#if view.made.length > 0}
  <section class="made" data-testid="made">
    <h2>What your stars made</h2>
    <ul>
      {#each view.made as line (line.what)}
        <li><strong>{line.what}</strong> {line.how}</li>
      {/each}
    </ul>
    <p class="note">
      A world is offered only by a red, an orange or a yellow dwarf, because only they last long
      enough. A white star lasts two to four billion years, about as long as Earth took to make
      anything bigger than a cell. A blue-white star lasts about a billion, and a blue giant a few
      hundred million at most.
    </p>
    {#if view.madeRedDwarf}
      <p class="note">
        Whether life could manage by a red dwarf is an open question. Red dwarfs flare, and their
        worlds keep one face to them. Here, it does.
      </p>
    {/if}
  </section>
{/if}

<style>
  .made {
    border: 1px solid var(--line);
    border-radius: 10px;
    background: rgba(9, 13, 26, 0.5);
    padding: 0.5rem 0.7rem 0.7rem;
  }

  h2 {
    margin: 0;
    font-size: 0.7rem;
    font-weight: 600;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    color: var(--dimmer);
  }

  ul {
    margin: 0.6rem 0 0;
    padding-left: 1rem;
    display: grid;
    gap: 0.35rem;
    font-size: 0.74rem;
    line-height: 1.45;
    color: var(--dim);
  }

  strong {
    font-weight: 600;
    color: var(--text);
  }

  .note {
    margin: 0.6rem 0 0;
    font-size: 0.72rem;
    line-height: 1.45;
    color: var(--dimmer);
  }
</style>
