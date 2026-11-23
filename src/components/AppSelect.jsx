import React from 'react';
import GlassSelect from './GlassSelect';

/**
 * Drop-in replacement for the native <select> that renders the app's own dropdown (GlassSelect)
 * instead of the operating-system menu. Accepts the same props and <option> children, and calls
 * onChange with an event-like object ({ target: { name, value } }, value).
 */
function collectOptions(children, out = []) {
  React.Children.forEach(children, (child) => {
    if (!child) return;
    if (child.type === React.Fragment) {
      collectOptions(child.props?.children, out);
    } else if (child.type === 'option') {
      const label = React.Children.toArray(child.props?.children).join('');
      out.push({
        value: child.props?.value !== undefined ? String(child.props.value) : label,
        label,
        disabled: child.props?.disabled,
      });
    } else if (child.type === 'optgroup') {
      out.push({ isHeader: true, value: `__group_${child.props?.label}`, label: child.props?.label });
      collectOptions(child.props?.children, out);
    }
  });
  return out;
}

export default function AppSelect({
  children,
  className = '',
  value,
  onChange,
  disabled,
  required,
  name,
  id,
  size = 'sm',
  placeholder,
  ...rest
}) {
  const options = collectOptions(children);

  // Preserve layout classes (width, min/max width, flex, margin) while filtering out
  // legacy input styling like border-slate-300 and bg-white that conflict with dropdown-btn-glass
  const layoutClasses = className
    .split(/\s+/)
    .filter((c) => {
      if (!c) return false;
      return /^(w-|max-w-|min-w-|flex|grow|shrink|col-|self-|m[trblxy]?-)/.test(c);
    })
    .join(' ');

  return (
    <GlassSelect
      id={id}
      name={name}
      size={size}
      value={value === undefined || value === null ? '' : String(value)}
      onChange={onChange}
      options={options}
      disabled={disabled}
      required={required}
      placeholder={placeholder}
      className={layoutClasses}
      {...rest}
    />
  );
}
