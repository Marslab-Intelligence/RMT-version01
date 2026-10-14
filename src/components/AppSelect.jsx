import React from 'react';
import GlassSelect from './GlassSelect';

/**
 * Drop-in replacement for the native <select> that renders the app's own dropdown (GlassSelect)
 * instead of the operating-system menu. Accepts the same props and <option> children, and calls
 * onChange with an event-like object ({ target: { name, value } }).
 */
function collectOptions(children, out = []) {
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    if (child.type === React.Fragment) {
      collectOptions(child.props.children, out);
    } else if (child.type === 'option') {
      const label = React.Children.toArray(child.props.children).join('');
      out.push({
        value: child.props.value !== undefined ? String(child.props.value) : label,
        label,
        disabled: child.props.disabled,
      });
    } else if (child.type === 'optgroup') {
      out.push({ isHeader: true, value: `__group_${child.props.label}`, label: child.props.label });
      collectOptions(child.props.children, out);
    }
  });
  return out;
}

export default function AppSelect({ children, className = '', value, onChange, disabled, required, name, id, size = 'sm', placeholder }) {
  const options = collectOptions(children);
  const wide = /\bw-full\b/.test(className);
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
      placeholder={placeholder || 'Select...'}
      className={wide ? 'w-full' : ''}
    />
  );
}
