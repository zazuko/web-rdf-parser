let nextDocumentScopeId = 0;

/**
 * Allocates a monotonic per-document prefix used to scope explicit blank node labels
 * (`d<N>_l_<label>`) and generated anonymous blank nodes (`d<N>_g_<M>`) into
 * disjoint namespaces per parsed document.
 */
export function nextBlankNodeScope(): string {
    return `d${++nextDocumentScopeId}_`;
}
