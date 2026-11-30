import { useState } from "react";
import { BROWSER_COPY } from "../../browser.ts";
import {
  DEVICE_PRESETS,
  VIEWPORT,
  addDevice,
  clampViewport,
  deviceOfChoice,
  removeDevice,
  type BrowserDevices,
  type DeviceChoice,
} from "../../browser-devices.ts";
import { AddDeviceForm } from "./AddDeviceForm.tsx";
import { Button } from "../controls/Button.tsx";
import { Dropdown } from "../controls/Dropdown.tsx";

const valueOf = (choice: DeviceChoice) => (typeof choice === "string" ? choice : `device:${choice.device}`);
const choiceOf = (value: string): DeviceChoice =>
  value === "fit" || value === "responsive" ? value : { device: value.slice("device:".length) };

/**
 * A width or height field: what is typed applies on Enter or when the field is left, as a size a viewport can be
 * (kept within its limits); not on each key, so typing 1280 never shows the page 1, 12 and 128 wide. Escape puts the
 * size back.
 */
function SizeField(props: { label: string; value: number; onChange: (n: number) => void }) {
  const { label, value, onChange } = props;
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    const n = Number(text);
    setText(null);
    if (text && Number.isFinite(n) && n > 0 && clampViewport(n) !== value) onChange(clampViewport(n));
  };
  return (
    <input
      type="number"
      className="text-field sm browser-size"
      aria-label={label}
      min={VIEWPORT.min}
      max={VIEWPORT.max}
      value={text ?? String(value)}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        else if (e.key === "Escape" && text !== null) {
          // The field's own Escape: the pane stays open.
          e.preventDefault();
          setText(null);
        }
      }}
      onBlur={commit}
    />
  );
}

/**
 * The device toolbar (STORY-74), as Chrome's: fit the pane, Responsive with its width and height, a current phone,
 * tablet or computer, or a device the user added. Adding one chooses it; removing the chosen one fits the pane again.
 */
export function DeviceToolbar({
  devices,
  onChange,
  scale = null,
}: {
  devices: BrowserDevices;
  onChange: (d: BrowserDevices) => void;
  /** The scale the device is drawn at to fit the pane; shown when it is scaled down, as Chrome shows it. */
  scale?: number | null;
}) {
  const [adding, setAdding] = useState(false);
  const device = deviceOfChoice(devices);
  const { choice, custom, responsive } = devices;
  const customChosen = typeof choice === "object" && custom.some((d) => d.name === choice.device);
  const presets = DEVICE_PRESETS.filter((p) => !custom.some((d) => d.name === p.name));
  return (
    <div className="browser-devices">
      <Dropdown
        compact
        name={BROWSER_COPY.device}
        value={device || choice === "fit" ? valueOf(choice) : "fit"}
        onChange={(value) => onChange({ ...devices, choice: choiceOf(value) })}
        options={[
          { value: "fit", label: BROWSER_COPY.fit },
          { value: "responsive", label: BROWSER_COPY.responsive },
          ...custom.map((d) => ({ value: `device:${d.name}`, label: d.name, group: BROWSER_COPY.custom })),
          ...presets.map((d) => ({ value: `device:${d.name}`, label: d.name, group: BROWSER_COPY.presets })),
        ]}
      />
      {choice === "responsive" ? (
        <span className="browser-sizes">
          <SizeField
            label={BROWSER_COPY.width}
            value={responsive.width}
            onChange={(width) => onChange({ ...devices, responsive: { ...responsive, width } })}
          />
          <span aria-hidden="true">×</span>
          <SizeField
            label={BROWSER_COPY.height}
            value={responsive.height}
            onChange={(height) => onChange({ ...devices, responsive: { ...responsive, height } })}
          />
        </span>
      ) : (
        device && (
          <span className="meta browser-size-text">
            {device.width} × {device.height}
          </span>
        )
      )}
      {device && scale !== null && scale < 1 && (
        <span className="meta browser-scale" title={BROWSER_COPY.scale(scale)}>
          {BROWSER_COPY.percent(scale)}
        </span>
      )}
      {customChosen && typeof choice === "object" && (
        <Button size="sm" onClick={() => onChange(removeDevice(devices, choice.device))}>
          {BROWSER_COPY.removeDevice}
        </Button>
      )}
      {!adding && (
        <Button size="sm" onClick={() => setAdding(true)}>
          {BROWSER_COPY.addDevice}
        </Button>
      )}
      {adding && (
        <AddDeviceForm
          from={device ?? { ...responsive, dpr: 1, mobile: false }}
          onAdd={(d) => {
            setAdding(false);
            onChange(addDevice(devices, d));
          }}
          onCancel={() => setAdding(false)}
        />
      )}
    </div>
  );
}
