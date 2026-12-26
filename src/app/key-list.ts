/**
 * Every key the program answers to, in one place, so none has to be
 * remembered. The panel that F1 opens draws this, with the keys of the
 * place you are in first. A key that is not here does nothing.
 */

/** Where a set of keys works. */
export type Place = 'anywhere' | 'global' | 'lists' | 'composer' | 'focus' | 'scratchpad' | 'pool' | 'projects' | 'ledger' | 'notes' | 'settings'

export interface KeyRow {
  /** Each key that does it. Any one of them will. */
  keys: readonly string[]
  does: string
}

export interface KeySection {
  place: Place
  title: string
  rows: readonly KeyRow[]
}

export const KEY_SECTIONS: readonly KeySection[] = [
  {
    place: 'anywhere',
    title: 'Anywhere',
    rows: [
      { keys: ['Ctrl+K', 'Ctrl+P'], does: 'Find anything: an action, a bet, a pool line, a project' },
      { keys: ['1', '2', '3', '4'], does: 'Bets, Projects, Pool, Ledger' },
      { keys: ['/', 'N'], does: 'Back to the known place: the Bets tab, with the caret in the composer' },
      { keys: ['F'], does: 'Focus on the running bet' },
      { keys: ['P'], does: 'Park a thought in the pool' },
      { keys: ['F1', 'Ctrl+/', '?'], does: 'Every key' },
      { keys: ['Ctrl+,', ','], does: 'Settings' },
      { keys: ['Ctrl+=', 'Ctrl+-', 'Ctrl+0'], does: 'Zoom in, out, and back to 100%' },
      { keys: ['F2'], does: 'Sound off and on' },
      { keys: ['Ctrl+W'], does: 'Put the column away on the taskbar while a bet is live, and the pill stands in for it. With none live, close it' },
      { keys: ['Ctrl+Q'], does: 'Quit, after asking while a bet is live' },
      { keys: ['Esc'], does: 'Step back out, one level at a time' },
    ],
  },
  {
    place: 'global',
    title: 'From any program',
    rows: [
      { keys: ['Ctrl+Alt+B'], does: "Show the column on the running bet's scratchpad, or put it away" },
      { keys: ['Ctrl+Alt+P'], does: 'Park a thought: a one-line box where the pill sits. Enter saves it and gives the keyboard back' },
      { keys: ['Ctrl+Alt+D'], does: 'Done on the running bet. The column comes up asking when' },
      { keys: ['Ctrl+Alt+Space'], does: 'Pause or resume the running bet' },
    ],
  },
  {
    place: 'lists',
    title: 'Lists',
    rows: [
      { keys: ['J', 'K', '↓', '↑'], does: 'Down and up through bets, lines, rows and projects' },
      { keys: ['Enter'], does: 'Open it: focus mode, a finished bet, a bet on a line, the next bet' },
      { keys: ['B'], does: 'Bet on it, or bet again' },
      { keys: ['Space'], does: 'Pause or resume a running bet' },
      { keys: ['D', 'G'], does: 'Done, or give up, after asking. Done asks when: Enter for now, or 10m for ten minutes ago' },
      { keys: ['Tab'], does: 'On to the next control, as everywhere' },
    ],
  },
  {
    place: 'composer',
    title: 'Composer',
    rows: [
      { keys: ['Tab'], does: 'Next field: estimate, project, Start. In Project, take the match in grey' },
      { keys: ['Enter'], does: 'Start the bet, from any field' },
      { keys: ['↓', '↑'], does: 'Through the suggestions. In Project, another match' },
      { keys: ['Ctrl+H'], does: 'Past bets, with what each took last time' },
      { keys: ['Esc'], does: 'Put the suggestions away. In Project, put back the project there was' },
    ],
  },
  {
    place: 'focus',
    title: 'Focus mode',
    rows: [
      { keys: ['Space'], does: 'Pause or resume' },
      { keys: ['D', 'G'], does: 'Done, or give up, after asking. Done asks when: Enter for now, or 10m for ten minutes ago' },
      { keys: ['W'], does: 'Write in the notes' },
      { keys: ['S'], does: "Swap to the project's notes and back" },
      { keys: ['O'], does: 'Draw the notes as an outline, and back' },
      { keys: ['Esc'], does: 'Leave the notes, then focus mode' },
    ],
  },
  {
    place: 'scratchpad',
    title: 'Scratchpad',
    rows: [
      { keys: ['Tab', 'Shift+Tab'], does: 'Move the line in or out. After the first letters of a keyword, Tab finishes it' },
      { keys: ['Enter'], does: 'Continue the list. On an empty item, step out of it' },
      { keys: ['Ctrl+Space'], does: "Say what the line's keyword is for, or list them all" },
      { keys: ['Space'], does: 'On an empty line or item, list the keywords. ↓ and ↑ choose, Enter takes one' },
      { keys: ['Esc'], does: 'Put the list away, wave off a keyword in grey, then leave the notes' },
    ],
  },
  {
    place: 'pool',
    title: 'Pool',
    rows: [
      { keys: ['Enter', 'B'], does: 'Bet on the line' },
      { keys: ['E'], does: 'Edit the line: its words, project, kind and description' },
      { keys: ['X'], does: 'Delete the line, after asking' },
      { keys: ['Space'], does: 'Keep a faded line' },
      { keys: ['A'], does: 'On a ticket: hand it to an agent with a time, or take it back' },
      { keys: ['Y'], does: 'On a line an agent proposed: approve it. X rejects it' },
    ],
  },
  {
    place: 'projects',
    title: 'Projects',
    rows: [
      { keys: ['Enter', 'B'], does: "Start the project's next bet, or set one" },
      { keys: ['T'], does: 'Make a ticket on it' },
      { keys: ['Alt+A'], does: 'Making a ticket: hand it to an agent as it is made' },
      { keys: ['E'], does: 'Edit the project and its next bet' },
      { keys: ['W'], does: 'Open its notes' },
      { keys: ['Space'], does: 'Park it, or bring a parked or done one back' },
      { keys: ['C'], does: 'Finish it, after asking what it produced' },
      { keys: ['X'], does: 'Delete the project, after asking' },
      { keys: ['Enter', 'B'], does: 'On one of its tickets: bet on it' },
      { keys: ['A'], does: 'On one of its tickets: hand it to an agent with a time, or take it back' },
      { keys: ['E', 'X'], does: 'On one of its tickets: edit it, or delete it after asking' },
      { keys: ['Y'], does: 'On a ticket an agent proposed: approve it. X rejects it' },
    ],
  },
  {
    place: 'notes',
    title: "A project's notes",
    rows: [
      { keys: ['W'], does: 'Write in the notes' },
      { keys: ['O'], does: 'Read them as an outline' },
      { keys: ['→', '←'], does: 'Unfold and fold a branch of the outline' },
      { keys: ['Enter'], does: 'On a branch, fold or unfold it. On a box, tick it. On code, copy it' },
      { keys: ['Esc'], does: 'Leave the notes, then the page' },
    ],
  },
  {
    place: 'ledger',
    title: 'Ledger',
    rows: [
      { keys: ['Enter'], does: 'Open a finished bet, or open and fold a week or a month' },
      { keys: ['B'], does: 'Bet on the same words again' },
      { keys: ['R'], does: 'In an opened bet: review it, with what goes to the pool and what to keep in the notes' },
    ],
  },
  {
    place: 'settings',
    title: 'Settings',
    rows: [
      { keys: ['Ctrl+F'], does: 'Search the settings. Up from the first section reaches the search too' },
      { keys: ['Enter'], does: 'In the search, open the first setting found' },
      { keys: ['J', 'K', '↓', '↑'], does: 'Along the sections, and through the controls of one' },
      { keys: ['Enter', '→'], does: 'Step into a section' },
      { keys: ['Esc'], does: 'Step back out, then close' },
    ],
  },
]

/** The sections with those of the places you are in first, in the order given. */
export function sectionsFor(places: readonly Place[]): KeySection[] {
  const here = places.flatMap((place) => KEY_SECTIONS.filter((section) => section.place === place))
  return [...here, ...KEY_SECTIONS.filter((section) => !here.includes(section))]
}
