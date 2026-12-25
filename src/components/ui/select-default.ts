type Option = { value: string; disabled: boolean; defaultSelected: boolean };
type List = { options: ArrayLike<Option>; selectedIndex: number };

/**
 * Makes a list follow its saved value (`defaultValue`). React applies it only when the list first
 * appears, so after a save the form went back to the old value, and the next save wrote that back.
 * A choice made since is kept: only a list that still shows the old saved value moves to the new
 * one. A value that is not in the list means its first option, as on a new page.
 */
export function followDefault(list: List, value: string) {
  const options = Array.from(list.options);
  const saved =
    options.find((o) => o.value === value) ?? options.find((o) => !o.disabled) ?? options[0];
  const before = options.find((o) => o.defaultSelected);
  if (!saved || saved === before) return;
  const showing = options[list.selectedIndex];
  const untouched = !showing || showing === (before ?? options.find((o) => !o.disabled));
  for (const o of options) if (o.defaultSelected !== (o === saved)) o.defaultSelected = o === saved;
  list.selectedIndex = options.indexOf(untouched ? saved : showing);
}
