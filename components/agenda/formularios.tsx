"use client";

import { useRef, useState } from "react";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import { SelectField } from "@/components/calculadora/select-field";
import { Button } from "@/components/ui/button";
import { DeleteButton } from "@/components/ui/delete-button";
import { newId } from "@/lib/agenda/almacen";
import { isIsoDate, todayIso } from "@/lib/agenda/fechas";
import { initialInspection } from "@/lib/agenda/inspecciones";
import {
  AGENDA_TEXT_MAX,
  APPOINTMENT_KIND_LABELS,
  type Appointment,
  type AppointmentKind,
  type Client,
  type InitialOverride,
  type Inspection,
  type InspectionResult,
  type Installation,
} from "@/lib/agenda/tipos";
import { parseDecimal } from "@/lib/formato";
import { INSTALLATION_KINDS, type InstallationKind } from "@/lib/normativa/itc-bt-05";
import { FormError, TextAreaField, TextField } from "./campos";
import { Sheet } from "./hoja";

interface Problem {
  /** `name` del campo que hay que corregir. */
  field: string;
  text: string;
}

/** Lo que falla al guardar: se dice junto a «Guardar» y el foco va al campo. */
function useProblem() {
  const [problem, setProblem] = useState<Problem | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const fail = (field: string, text: string) => {
    setProblem({ field, text });
    formRef.current?.querySelector<HTMLElement>(`[name="${field}"]`)?.focus();
  };
  return { problem, fail, form: { ref: formRef, onChange: () => setProblem(null) }, invalid: (field: string) => (problem?.field === field ? true : undefined) };
}

/** ¿Ha cambiado algo desde que se abrió el formulario? */
function useUnsaved(...values: string[]): boolean {
  const now = JSON.stringify(values);
  const [initial] = useState(now);
  return now !== initial;
}

/** Pie de un formulario: el error, si lo hay, y los botones. */
function FormFooter({ problem, children }: { problem: Problem | null; children: React.ReactNode }) {
  return (
    <>
      {problem ? (
        <div className="basis-full">
          <FormError>{problem.text}</FormError>
        </div>
      ) : null}
      {children}
    </>
  );
}

// ---------------------------------------------------------------- Cliente

export function ClientForm({
  client,
  onSave,
  onDelete,
  onClose,
}: {
  client: Client | null;
  onSave: (client: Client) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(client?.name ?? "");
  const [phone, setPhone] = useState(client?.phone ?? "");
  const [email, setEmail] = useState(client?.email ?? "");
  const [idNumber, setIdNumber] = useState(client?.idNumber ?? "");
  const [address, setAddress] = useState(client?.address ?? "");
  const [postalCode, setPostalCode] = useState(client?.postalCode ?? "");
  const [town, setTown] = useState(client?.town ?? "");
  const [province, setProvince] = useState(client?.province ?? "");
  const [notes, setNotes] = useState(client?.notes ?? "");
  const { problem, fail, form, invalid } = useProblem();
  const unsaved = useUnsaved(name, phone, email, idNumber, address, postalCode, town, province, notes);

  const save = () => {
    if (!name.trim()) return fail("name", "Pon al menos el nombre del cliente.");
    onSave({
      id: client?.id ?? newId("c"),
      name: name.trim(),
      phone: phone.trim(),
      email: email.trim(),
      idNumber: idNumber.trim().toUpperCase(),
      address: address.trim(),
      postalCode: postalCode.trim(),
      town: town.trim(),
      province: province.trim(),
      notes: notes.trim(),
      createdAt: client?.createdAt ?? todayIso(),
    });
  };

  return (
    <Sheet
      title={client ? "Editar cliente" : "Nuevo cliente"}
      onClose={onClose}
      unsaved={unsaved}
      footer={
        <FormFooter problem={problem}>
          <Button onClick={save}>Guardar</Button>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          {onDelete ? (
            <div className="ml-auto">
              <DeleteButton size="compact" className="text-bad-text hover:bg-bad-soft" onConfirm={onDelete} label="Borrar cliente" />
            </div>
          ) : null}
        </FormFooter>
      }
    >
      <form {...form} className="grid gap-4" onSubmit={(event) => (event.preventDefault(), save())}>
        <TextField label="Nombre o empresa" name="name" aria-invalid={invalid("name")} value={name} maxLength={AGENDA_TEXT_MAX.name} onChange={setName} autoComplete="off" data-autofocus="" />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Teléfono" type="tel" inputMode="tel" value={phone} onChange={setPhone} maxLength={AGENDA_TEXT_MAX.other} autoComplete="off" />
          <TextField label="Email" type="email" inputMode="email" value={email} onChange={setEmail} maxLength={AGENDA_TEXT_MAX.other} autoComplete="off" />
        </div>
        <TextField
          label="NIF o NIE"
          value={idNumber}
          onChange={setIdNumber}
          maxLength={AGENDA_TEXT_MAX.idNumber}
          autoComplete="off"
          autoCapitalize="characters"
          hint="Para el titular de la memoria y el presupuesto."
          className="sm:max-w-60"
        />
        <TextField label="Domicilio" value={address} maxLength={AGENDA_TEXT_MAX.address} onChange={setAddress} autoComplete="off" hint="El del cliente. El de cada instalación va en la instalación." />
        <div className="grid gap-4 sm:grid-cols-[8rem_minmax(0,1fr)_minmax(0,1fr)]">
          <TextField label="Código postal" inputMode="numeric" value={postalCode} onChange={setPostalCode} maxLength={AGENDA_TEXT_MAX.postalCode} autoComplete="off" />
          <TextField label="Localidad" value={town} maxLength={AGENDA_TEXT_MAX.town} onChange={setTown} autoComplete="off" />
          <TextField label="Provincia" value={province} maxLength={AGENDA_TEXT_MAX.province} onChange={setProvince} autoComplete="off" />
        </div>
        <TextAreaField label="Notas" value={notes} onChange={setNotes} maxLength={AGENDA_TEXT_MAX.other} placeholder="Horario, a quién preguntar, llaves…" />
        {onDelete ? <p className="text-sm text-muted-foreground">Borrar el cliente borra también sus instalaciones.</p> : null}
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}

// ---------------------------------------------------------------- Instalación

const kindOptions = (Object.keys(INSTALLATION_KINDS) as InstallationKind[]).map((kind) => ({
  value: kind,
  label: INSTALLATION_KINDS[kind].label,
}));

export function InstallationForm({
  installation,
  clientId,
  onSave,
  onDelete,
  onClose,
}: {
  installation: Installation | null;
  clientId: string;
  onSave: (installation: Installation) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const [address, setAddress] = useState(installation?.address ?? "");
  const [kind, setKind] = useState<InstallationKind>(installation?.kind ?? "vivienda");
  const [power, setPower] = useState(installation?.powerKw != null ? String(installation.powerKw).replace(".", ",") : "");
  const [spaces, setSpaces] = useState(installation?.parkingSpaces != null ? String(installation.parkingSpaces) : "");
  const [override, setOverride] = useState<InitialOverride>(installation?.initialOverride ?? "auto");
  const [certificateDate, setCertificateDate] = useState(installation?.certificateDate ?? "");
  const [notes, setNotes] = useState(installation?.notes ?? "");
  const { problem, fail, form, invalid } = useProblem();
  const unsaved = useUnsaved(address, kind, power, spaces, override, certificateDate, notes);

  const powerKw = power.trim() ? parseDecimal(power) : null;
  const parkingSpaces = spaces.trim() ? Number.parseInt(spaces, 10) : null;
  const preview = initialInspection({
    kind,
    powerKw: powerKw !== null && powerKw >= 0 ? powerKw : null,
    parkingSpaces: parkingSpaces !== null && Number.isFinite(parkingSpaces) ? parkingSpaces : null,
    initialOverride: override,
  });

  const save = () => {
    if (!address.trim()) return fail("address", "Pon la dirección o un nombre para reconocer la instalación.");
    if (power.trim() && (powerKw === null || powerKw < 0)) return fail("power", "La potencia no es un número válido.");
    if (spaces.trim() && (parkingSpaces === null || !Number.isFinite(parkingSpaces) || parkingSpaces < 0))
      return fail("spaces", "El número de plazas no es válido.");
    if (certificateDate && !isIsoDate(certificateDate)) return fail("certificateDate", "La fecha del certificado no es válida.");
    onSave({
      id: installation?.id ?? newId("i"),
      clientId,
      address: address.trim(),
      kind,
      powerKw,
      parkingSpaces: kind === "aparcamiento" ? parkingSpaces : null,
      initialOverride: override,
      certificateDate: certificateDate || null,
      inspections: installation?.inspections ?? [],
      notes: notes.trim(),
      createdAt: installation?.createdAt ?? todayIso(),
    });
  };

  return (
    <Sheet
      title={installation ? "Editar instalación" : "Nueva instalación"}
      onClose={onClose}
      unsaved={unsaved}
      footer={
        <FormFooter problem={problem}>
          <Button onClick={save}>Guardar</Button>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          {onDelete ? (
            <div className="ml-auto">
              <DeleteButton size="compact" className="text-bad-text hover:bg-bad-soft" onConfirm={onDelete} label="Borrar instalación" />
            </div>
          ) : null}
        </FormFooter>
      }
    >
      <form {...form} className="grid gap-4" onSubmit={(event) => (event.preventDefault(), save())}>
        <TextField label="Dirección o nombre" name="address" aria-invalid={invalid("address")} value={address} onChange={setAddress} maxLength={AGENDA_TEXT_MAX.address} autoComplete="off" placeholder="Calle Mayor 4, bajo" />
        <SelectField label="Tipo de instalación" options={kindOptions} value={kind} onChange={setKind} />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Potencia instalada (kW)"
            name="power"
            aria-invalid={invalid("power")}
            inputMode="decimal"
            value={power}
            onChange={setPower}
            placeholder="9,2"
            hint={kind === "zonas-comunes" ? "La potencia total del edificio." : "La del certificado."}
          />
          {kind === "aparcamiento" ? (
            <TextField label="Plazas de aparcamiento" name="spaces" aria-invalid={invalid("spaces")} inputMode="numeric" value={spaces} onChange={setSpaces} placeholder="30" />
          ) : null}
          <TextField
            label="Fecha del certificado"
            name="certificateDate"
            aria-invalid={invalid("certificateDate")}
            type="date"
            value={certificateDate}
            onChange={setCertificateDate}
            hint="O de la puesta en servicio. Desde aquí se cuenta la primera inspección periódica."
          />
        </div>
        <SegmentedField
          label="¿Pasó inspección inicial?"
          value={override}
          onChange={setOverride}
          options={[
            { value: "auto", label: "Según el tipo" },
            { value: "si", label: "Sí" },
            { value: "no", label: "No" },
          ]}
        />
        <p
          className={
            preview.required === null
              ? "rounded-control bg-warn-soft px-3.5 py-2.5 text-[0.9375rem] text-warn-text"
              : "rounded-control bg-muted px-3.5 py-2.5 text-[0.9375rem] text-muted-foreground"
          }
        >
          {preview.reason}
        </p>
        <TextAreaField label="Notas" value={notes} onChange={setNotes} maxLength={AGENDA_TEXT_MAX.other} placeholder="Dónde está el cuadro, CUPS, nº de certificado…" />
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}

// ---------------------------------------------------------------- Inspección

export function InspectionForm({ onSave, onClose }: { onSave: (inspection: Inspection) => void; onClose: () => void }) {
  const [date, setDate] = useState(todayIso());
  const [result, setResult] = useState<InspectionResult>("favorable");
  const [body, setBody] = useState("");
  const [notes, setNotes] = useState("");
  const { problem, fail, form, invalid } = useProblem();
  const unsaved = useUnsaved(date, result, body, notes);

  const save = () => {
    if (!isIsoDate(date)) return fail("date", "Pon la fecha de la inspección.");
    onSave({ id: newId("p"), date, result, body: body.trim(), notes: notes.trim() });
  };

  return (
    <Sheet
      title="Anotar inspección"
      onClose={onClose}
      unsaved={unsaved}
      footer={
        <FormFooter problem={problem}>
          <Button onClick={save}>Guardar</Button>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
        </FormFooter>
      }
    >
      <form {...form} className="grid gap-4" onSubmit={(event) => (event.preventDefault(), save())}>
        <TextField label="Fecha de la inspección" name="date" aria-invalid={invalid("date")} type="date" value={date} onChange={setDate} />
        <SegmentedField
          label="Resultado"
          value={result}
          onChange={setResult}
          options={[
            { value: "favorable", label: "Favorable" },
            { value: "condicionada", label: "Condicionada" },
            { value: "negativa", label: "Negativa" },
          ]}
        />
        {result === "condicionada" ? (
          <p className="rounded-control bg-warn-soft px-3.5 py-2.5 text-[0.9375rem] text-warn-text">
            Si la instalación ya está en servicio, hay como máximo 6 meses para corregir los defectos (ITC-BT-05, 5.2.2.b). Te lo apunto en la
            agenda.
          </p>
        ) : null}
        {result === "negativa" ? (
          <p className="rounded-control bg-bad-soft px-3.5 py-2.5 text-[0.9375rem] text-bad-text">
            Con un defecto muy grave, el organismo de control manda el certificado negativo a la comunidad autónoma (ITC-BT-05, 5.2.3).
          </p>
        ) : null}
        <TextField label="Organismo de control" value={body} onChange={setBody} maxLength={AGENDA_TEXT_MAX.other} autoComplete="off" />
        <TextAreaField label="Defectos o notas" value={notes} onChange={setNotes} maxLength={AGENDA_TEXT_MAX.other} />
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}

// ---------------------------------------------------------------- Cita

const appointmentKindOptions = (Object.keys(APPOINTMENT_KIND_LABELS) as AppointmentKind[]).map((kind) => ({
  value: kind,
  label: APPOINTMENT_KIND_LABELS[kind],
}));

const durationOptions = [
  { value: "30", label: "30 min" },
  { value: "60", label: "1 hora" },
  { value: "120", label: "2 horas" },
  { value: "240", label: "Media jornada" },
  { value: "480", label: "Jornada" },
] as const;

export interface AppointmentDraft {
  date?: string;
  kind?: AppointmentKind;
  title?: string;
  clientId?: string | null;
  installationId?: string | null;
}

export function AppointmentForm({
  appointment,
  draft,
  clients,
  installations,
  onSave,
  onDelete,
  onClose,
}: {
  appointment: Appointment | null;
  draft?: AppointmentDraft;
  clients: ReadonlyArray<Client>;
  installations: ReadonlyArray<Installation>;
  onSave: (appointment: Appointment) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const [date, setDate] = useState(appointment?.date ?? draft?.date ?? todayIso());
  const [time, setTime] = useState(appointment?.time ?? "");
  const [duration, setDuration] = useState(String(appointment?.durationMin ?? 60));
  const [kind, setKind] = useState<AppointmentKind>(appointment?.kind ?? draft?.kind ?? "visita");
  const [title, setTitle] = useState(appointment?.title ?? draft?.title ?? "");
  const [clientId, setClientId] = useState(appointment?.clientId ?? draft?.clientId ?? "");
  const [installationId, setInstallationId] = useState(appointment?.installationId ?? draft?.installationId ?? "");
  const [notes, setNotes] = useState(appointment?.notes ?? "");
  const { problem, fail, form, invalid } = useProblem();
  const unsaved = useUnsaved(date, time, duration, kind, title, clientId, installationId, notes);

  const clientInstallations = installations.filter((installation) => installation.clientId === clientId);
  const sortedClients = [...clients].sort((a, b) => a.name.localeCompare(b.name, "es"));

  const save = () => {
    if (!isIsoDate(date)) return fail("date", "Pon la fecha de la cita.");
    const finalTitle = title.trim() || `${APPOINTMENT_KIND_LABELS[kind]}${clientId ? ` · ${clients.find((c) => c.id === clientId)?.name ?? ""}` : ""}`;
    onSave({
      id: appointment?.id ?? newId("a"),
      date,
      time,
      durationMin: Number(duration) || 60,
      kind,
      title: finalTitle,
      clientId: clientId || null,
      installationId: clientId && installationId ? installationId : null,
      done: appointment?.done ?? false,
      notes: notes.trim(),
    });
  };

  return (
    <Sheet
      title={appointment ? "Editar cita" : "Nueva cita"}
      onClose={onClose}
      unsaved={unsaved}
      footer={
        <FormFooter problem={problem}>
          <Button onClick={save}>Guardar</Button>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          {onDelete ? (
            <div className="ml-auto">
              <DeleteButton size="compact" className="text-bad-text hover:bg-bad-soft" onConfirm={onDelete} label="Borrar cita" />
            </div>
          ) : null}
        </FormFooter>
      }
    >
      <form {...form} className="grid gap-4" onSubmit={(event) => (event.preventDefault(), save())}>
        <SelectField label="Tipo" options={appointmentKindOptions} value={kind} onChange={setKind} />
        <TextField label="Qué hay que hacer" value={title} onChange={setTitle} maxLength={AGENDA_TEXT_MAX.title} autoComplete="off" placeholder="Cambiar el cuadro" />
        <div className="grid grid-cols-2 gap-4">
          <TextField label="Día" name="date" aria-invalid={invalid("date")} type="date" value={date} onChange={setDate} />
          <TextField label="Hora" type="time" value={time} onChange={setTime} hint="Vacía: todo el día." />
        </div>
        {time ? (
          <SelectField label="Duración" options={durationOptions} value={duration as (typeof durationOptions)[number]["value"]} onChange={setDuration} />
        ) : null}
        <SelectField
          label="Cliente"
          options={[{ value: "", label: "Sin cliente" }, ...sortedClients.map((client) => ({ value: client.id, label: client.name }))]}
          value={clientId}
          onChange={(value) => {
            setClientId(value);
            setInstallationId("");
          }}
        />
        {clientInstallations.length > 0 ? (
          <SelectField
            label="Instalación"
            options={[{ value: "", label: "Sin indicar" }, ...clientInstallations.map((installation) => ({ value: installation.id, label: installation.address }))]}
            value={installationId}
            onChange={setInstallationId}
          />
        ) : null}
        <TextAreaField label="Notas" value={notes} onChange={setNotes} maxLength={AGENDA_TEXT_MAX.other} placeholder="Material que llevar, llaves…" />
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}
