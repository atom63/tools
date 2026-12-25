import { applyCommand, checkCommand, describeCommand, diffCommand, formulasCommand, generateCommand, inspectCommand, newCommand, packCommand, renderCommand, toolsCommand, unpackCommand, verdictsCommand } from './commands'

export interface CliIO {
  cwd: string
  stdout: (text: string) => void
  stderr: (text: string) => void
}

const USAGE = `axis — ATOM63 Tools procedures from the command line

  axis tools                                   list procedures
  axis describe <tool>                         inputs, parameters and presets as JSON
  axis new <tool> [--preset p] [--set id=value ...] [--seed n] -o <file> [--force]
  axis describe page                           what a page file (axis/2) accepts, as JSON
  axis formulas [request] [--json]             the short names a poster is asked for with, or what a request names and how to build it
  axis apply <page> <names> [-o file] [--force]   puts the named fx and films on a page
  axis check <file ...>                        validate configurations
  axis render <file ...> [--svg] [--png] [--mp4] [--grid] [--out dir]
  axis diff <page> [older page] [--json]       what was changed by hand in the studio since you wrote it
  axis generate <page> [--count n] [--pick n] [--force]   other arrangements of its words and picture, as files beside it
  axis generate <page> <page>… --series [--force]   the pages as one series: one arrangement and title size for all, a set per arrangement
  axis inspect <page ...>                      measures the rendered page and names what to put right
  axis verdicts [folder | file ...]            the yes or no each version got in the studio, and why not
  axis pack <page> [-o file] [--force]         a page with its photos in the file, to open anywhere
  axis unpack <page> [-o file] [--force]       the photos of a page out again, as files beside it

See docs/AGENT.md.
`

/** Runs one command; returns the exit code. */
export async function run(argv: string[], io: CliIO): Promise<number> {
  const [command, ...rest] = argv
  try {
    switch (command) {
      case 'tools':
        return toolsCommand(io)
      case 'describe':
        return describeCommand(rest, io)
      case 'new':
        return await newCommand(rest, io)
      case 'formulas':
        return formulasCommand(rest, io)
      case 'apply':
        return await applyCommand(rest, io)
      case 'check':
        return await checkCommand(rest, io)
      case 'diff':
        return await diffCommand(rest, io)
      case 'generate':
        return await generateCommand(rest, io)
      case 'verdicts':
        return await verdictsCommand(rest, io)
      case 'inspect':
        return await inspectCommand(rest, io)
      case 'pack':
        return await packCommand(rest, io)
      case 'unpack':
        return await unpackCommand(rest, io)
      case 'render':
        return await renderCommand(rest, io)
      default:
        io.stderr(command && command !== 'help' && command !== '--help' ? `unknown command ${command}\n\n${USAGE}` : USAGE)
        return command && command !== 'help' && command !== '--help' ? 1 : 0
    }
  } catch (error) {
    io.stderr(`${error instanceof Error ? error.message : String(error)}\n`)
    return 1
  }
}
