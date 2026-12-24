/** Display text for one parameter. Options are keyed by option value. */
export interface ParameterText {
  label?: string
  hint?: string
  options?: Record<string, string>
}

/** Display text for one tool. Inputs and parameters fall back to `shared` when a tool has no entry of its own. */
export interface ToolText {
  name: string
  description: string
  inputs: Record<string, string>
  params: Record<string, ParameterText>
  presets: Record<string, string>
}

/**
 * Everything the studio shows about the tools in one language. Ids are the ids in the tool
 * definitions; the text in a definition itself is an internal name, not what the UI shows.
 */
export interface ToolTexts {
  shared: {
    inputs: Record<string, string>
    params: Record<string, ParameterText>
    /** Palette presets by id (also the options of `palette.preset`). */
    palettes: Record<string, string>
    /** Bundled sample photos by image key. */
    samples: Record<string, string>
    /** Stat tile labels, keyed by the label a tool's `summarize` returns. */
    stats: Record<string, string>
    /** Stat tile values that are words rather than numbers. */
    statValues: Record<string, string>
  }
  tools: Record<string, ToolText>
}
