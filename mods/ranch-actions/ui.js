// Small styled parts of the dialog. `t` is theme().

import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input, Textarea } from "gpui-base";
import { settings } from "herdr";

export const icon = (name) => `mods/ranch-actions/${name}.svg`;
export const mono = () => settings()?.font_family ?? "JetBrains Mono";
export const tint = (color, alpha) => (/^#[0-9a-f]{6}$/i.test(color || "") ? color + alpha : color);

/** kind: "plain" | "primary" | "danger". */
export function button(t, id, text, action, { kind = "plain", iconName = null, tip = null, disabled = false } = {}) {
  const primary = kind === "primary";
  const fg = disabled ? t.dim : primary ? t.solid_foreground : kind === "danger" ? t.blocked : t.foreground;
  return h_flex().id(id).h(28).px(11).gap(6).items_center().flex_none().rounded(7)
    .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
    .text_color(fg).text_size(12).font_medium()
    .when(disabled, (e) => e.opacity(0.6))
    .when(!disabled, (e) => e.cursor_pointer().hover((s) => s.opacity(0.85)).on_click((_e, cx) => { cx.stop_propagation(); action(cx); }))
    .when(Boolean(tip), (e) => e.tooltip(tip))
    .when(Boolean(iconName), (e) => e.child(svg(icon(iconName)).size(13).flex_none().text_color(fg)))
    .child(text);
}

export function iconButton(t, id, iconName, tip, action, color = null) {
  return div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
    .hover((s) => s.bg(t.hover)).tooltip(tip)
    .on_click((_e, cx) => { cx.stop_propagation(); action(cx); })
    .child(svg(icon(iconName)).size(14).text_color(color ?? t.muted));
}

export const tile = (t, name, color, size = 32) => div().size(size).flex_none().rounded(9).flex().items_center().justify_center()
  .bg(tint(color, "1f")).child(svg(icon(name)).size(Math.round(size / 2)).text_color(color));

/** The top bar of every view: optional back arrow, icon tile, title and subtitle, extra controls, ×. */
export function header(t, { back, iconName, color = t.accent, title, sub, right, close }) {
  return h_flex().w_full().h(58).px(16).gap(12).items_center().flex_none().border_b(1).border_color(t.border)
    .when(Boolean(back), (e) => e.child(iconButton(t, "ra-back", "back", "Back (Esc)", back)))
    .child(tile(t, iconName, color))
    .child(v_flex().flex_1().min_w(0).gap(1)
      .child(div().text_size(15).font_semibold().truncate().child(title))
      .when(Boolean(sub), (e) => e.child(div().text_size(11.5).text_color(t.dim).truncate().child(sub))))
    .when(Boolean(right), (e) => e.child(right))
    .when(Boolean(close), (e) => e.child(iconButton(t, "ra-close", "close", "Close", close)));
}

export const footer = (t) => h_flex().w_full().px(16).py(12).gap(8).items_center().flex_none().border_t(1).border_color(t.border).bg(t.surface);

export const field = (t, state) => Input.new(state).w_full().h(30).px(9).rounded(7).border_1().border_color(t.input).bg(t.background)
  .text_size(12.3).text_color(t.foreground);

export const area = (t, state) => Textarea.new(state).w_full().px(9).py(6).rounded(7).border_1().border_color(t.input).bg(t.background)
  .text_size(12.3).text_color(t.foreground);

/** options: [{ value, label }]. */
export function segmented(t, id, options, value, pick) {
  return h_flex().flex_none().flex_wrap().p(3).gap(2).rounded(8).bg(t.background).border_1().border_color(t.border)
    .children(options.map((o, i) => h_flex().id(`${id}-${i}`).h(26).px(11).items_center().rounded(6).cursor_pointer().text_size(12)
      .bg(o.value === value ? t.raised : t.background).text_color(o.value === value ? t.foreground : t.muted)
      .when(o.value === value, (e) => e.font_semibold().border_1().border_color(t.input))
      .hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => pick(o.value, cx))
      .child(o.label)));
}

export function toggle(t, id, on, flip) {
  return h_flex().id(id).gap(8).items_center().cursor_pointer().flex_none()
    .on_click((_e, cx) => flip(cx))
    .child(div().w(30).h(17).rounded(9).p(2).flex().bg(on ? t.accent : t.input).when(on, (e) => e.justify_end())
      .child(div().size(13).rounded(7).bg(on ? t.accent_foreground : t.foreground)))
    .child(div().text_size(12).text_color(t.foreground).child(on ? "On" : "Off"));
}

/** A form row: label and hint on the left, the control (and an error) on the right. */
export function formRow(t, label, hint, control, error = null) {
  return h_flex().w_full().gap(20).py(14).items_start().border_b(1).border_color(t.border)
    .child(v_flex().w(200).flex_none().gap(3).pt(5)
      .child(div().text_size(12.5).font_medium().child(label))
      .when(Boolean(hint), (e) => e.child(div().text_size(11.2).text_color(t.dim).child(hint))))
    .child(v_flex().flex_1().min_w(0).gap(6).items_start().child(control)
      .when(Boolean(error), (e) => e.child(errorLine(t, error))));
}

export function errorLine(t, text, color = t.blocked) {
  return h_flex().w_full().gap(5).items_start().text_size(11.2).text_color(color)
    .child(svg(icon("alert")).size(12).flex_none().text_color(color))
    .child(div().flex_1().min_w(0).whitespace_normal().child(String(text)));
}

/** A small label with an icon (the chips of a row). */
export function chip(t, iconName, text, color = null) {
  return h_flex().flex_none().gap(5).items_center().h(20).px(7).rounded(5)
    .bg(color ? tint(color, "14") : t.background).border_1().border_color(color ? tint(color, "55") : t.border)
    .child(svg(icon(iconName)).size(11).flex_none().text_color(color ?? t.dim))
    .child(div().text_size(11).text_color(color ?? t.muted).child(text));
}

export const code = (t, text) => div().w_full().p(10).rounded(7).bg(t.background).border_1().border_color(t.border)
  .font_family(mono()).text_size(11.5).text_color(t.foreground).whitespace_normal().child(text);
