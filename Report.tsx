import { useEffect, useRef, useState, type ChangeEvent } from "react";
import type { User } from "firebase/auth";
import { MapPin, Sparkles } from "lucide-react";
import { api, auth } from "./client";
import { addLocalItem } from "./guestStore";

const mapsApiKey = import.meta.env.VITE_MAPS_API_KEY;
let mapsLoader: Promise<void> | undefined;

const CATEGORY_PRESETS = [
  "Bags",
  "Electronics",
  "Keys",
  "Wallet",
  "Documents",
  "Accessories",
  "Clothing",
  "Other",
];

function loadMaps() {
  return (mapsLoader ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src =
      "https://maps.googleapis.com/maps/api/js?key=" +
      encodeURIComponent(mapsApiKey);
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Unable to load Maps"));
    document.head.append(script);
  }));
}

type DraftFields = Record<string, string>;

type ReportProps = {
  type: "lost" | "found";
  user: User | null;
  go: (page: string) => void;
};

/** Form for submitting a lost or found item report with optional photo analysis and map location. */
export default function Report({ type, user, go }: ReportProps) {
  const storageKey = "draft-" + type;
  const [draft, setDraft] = useState<DraftFields>(() => {
    try {
      return JSON.parse(
        sessionStorage.getItem(storageKey) || "{}",
      ) as DraftFields;
    } catch {
      return {};
    }
  });
  const [statusMessage, setStatusMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(
    null,
  );

  const updateDraft = (patch: DraftFields) =>
    setDraft((previous) => ({ ...previous, ...patch }));

  useEffect(() => {
    if (!mapsApiKey) return;
    let active = true;
    loadMaps()
      .then(() => {
        if (!active || !mapContainerRef.current) return;
        const map = new google.maps.Map(mapContainerRef.current, {
          center: { lat: 20, lng: 78 },
          zoom: 4,
        });
        const marker = new google.maps.Marker({ map });
        map.addListener("click", async (event: google.maps.MapMouseEvent) => {
          if (!event.latLng) return;
          marker.setPosition(event.latLng);
          const point = event.latLng.toJSON();
          setCoords(point);
          try {
            const geocoded = await new google.maps.Geocoder().geocode({
              location: point,
            });
            updateDraft({
              location: geocoded.results[0].formatted_address,
            });
          } catch {
            updateDraft({ location: `${point.lat}, ${point.lng}` });
          }
        });
      })
      .catch(() =>
        setStatusMessage("Map unavailable. Enter the location manually."),
      );
    return () => {
      active = false;
    };
  }, []);

  function saveDraft() {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(draft));
      setStatusMessage("Draft saved in this tab until you close it.");
    } catch {
      setStatusMessage(
        "Draft too large for this browser. Try a smaller photo.",
      );
    }
  }

  async function handleSubmit(analyzeOnly = false) {
    setSubmitting(true);
    setStatusMessage("");
    try {
      if (!auth || !user) {
        if (analyzeOnly) {
          setStatusMessage(
            "Photo attached locally. Complete the item details below and submit your report.",
          );
          return;
        }
        addLocalItem({
          type,
          name: draft.name || "",
          category: draft.category || "",
          brand: draft.brand || "",
          model: draft.model || "",
          color: draft.color || "",
          date: draft.date || "",
          description: draft.description || "",
          location: draft.location || "",
          evidence: draft.evidence || "",
        });
        sessionStorage.removeItem(storageKey);
        go("dashboard");
        return;
      }

      if (analyzeOnly) {
        const result = await api<Record<string, string>>({
          action: "analyze",
          image: draft.image,
        });
        updateDraft(
          Object.fromEntries(
            ["brand", "model", "category", "description", "color"].map(
              (key) => [key, result[key] || draft[key] || ""],
            ),
          ),
        );
        setStatusMessage("Review the suggested details before submitting.");
        return;
      }

      let resolvedCoords = coords;
      if (mapsApiKey && !resolvedCoords) {
        await loadMaps();
        const geocoded = await new google.maps.Geocoder().geocode({
          address: draft.location,
        });
        resolvedCoords = geocoded.results[0].geometry.location.toJSON();
      }
      await api({
        brand: "",
        model: "",
        color: "",
        ...draft,
        ...resolvedCoords,
        date: new Date(draft.date).toISOString(),
        action: "report",
        type,
      });
      sessionStorage.removeItem(storageKey);
      go("dashboard");
    } catch (error) {
      saveDraft();
      setStatusMessage(
        error instanceof Error ? error.message : "Unable to submit report.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  function renderField(
    key: string,
    label: string,
    options: { required?: boolean; multiline?: boolean; list?: string } = {},
  ) {
    const { required = false, multiline = false, list } = options;
    const handleChange = (
      event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => {
      if (key === "location") setCoords(null);
      updateDraft({ [key]: event.target.value });
    };
    const sharedProps = {
      id: `report-${type}-${key}`,
      value: draft[key] || "",
      required,
      maxLength: multiline ? 1200 : 120,
      onChange: handleChange,
    };

    return (
      <label
        htmlFor={sharedProps.id}
        className={multiline || key === "location" ? "wide" : ""}
      >
        <span>
          {label}
          {required ? " *" : ""}
        </span>
        {multiline ? (
          <textarea {...sharedProps} />
        ) : (
          <input
            {...sharedProps}
            list={list}
            type={key === "date" ? "datetime-local" : "text"}
          />
        )}
      </label>
    );
  }

  return (
    <section
      className="wrap page report"
      aria-labelledby={`report-heading-${type}`}
    >
      <h1 id={`report-heading-${type}`}>Report a {type} item</h1>
      <p>
        Describe the item without revealing private identifiers. Fields marked *
        are required.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void handleSubmit(false);
        }}
      >
        <label className="wide" htmlFor={`report-${type}-photo`}>
          <span>Item photo · JPG, PNG or WebP up to 2 MB</span>
          <input
            id={`report-${type}-photo`}
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/webp,image/png"
            onChange={async (event) => {
              const selectedFile = event.target.files?.[0];
              updateDraft({ image: "" });
              if (!selectedFile) return;
              try {
                if (
                  selectedFile.size > 2000000 ||
                  !["image/jpeg", "image/png", "image/webp"].includes(
                    selectedFile.type,
                  )
                ) {
                  throw new Error("Invalid file");
                }
                (await createImageBitmap(selectedFile)).close();
                const reader = new FileReader();
                reader.onload = () =>
                  updateDraft({ image: String(reader.result) });
                reader.readAsDataURL(selectedFile);
                setStatusMessage("");
              } catch {
                event.target.value = "";
                setStatusMessage("Choose a valid JPG, PNG or WebP under 2 MB.");
              }
            }}
          />
        </label>

        {draft.image && (
          <div className="actions wide">
            <img src={draft.image} alt="Selected item preview" />
            <button
              type="button"
              className="btn"
              disabled={submitting}
              onClick={() => void handleSubmit(true)}
            >
              <Sparkles aria-hidden="true" />
              Analyze photo
            </button>
          </div>
        )}

        {renderField("name", "Item name", { required: true })}
        {renderField("category", "Category", {
          required: true,
          list: "reclaim-categories",
        })}
        <datalist id="reclaim-categories">
          {CATEGORY_PRESETS.map((category) => (
            <option key={category} value={category} />
          ))}
        </datalist>

        {renderField("brand", "Brand")}
        {renderField("model", "Model")}
        {renderField("color", "Color")}
        {renderField("date", "Date and time " + type, { required: true })}
        {renderField("description", "Item description", {
          required: true,
          multiline: true,
        })}
        {renderField("location", "Public place or neighborhood", {
          required: true,
        })}

        {mapsApiKey ? (
          <div
            ref={mapContainerRef}
            className="map wide"
            role="application"
            aria-label="Interactive map to pick the item location"
          />
        ) : (
          <a
            className="wide"
            href={
              "https://www.google.com/maps/search/?api=1&query=" +
              encodeURIComponent(draft.location || "near me")
            }
            target="_blank"
            rel="noopener noreferrer"
          >
            <MapPin aria-hidden="true" />
            Check location in Google Maps
          </a>
        )}

        {renderField(
          "evidence",
          "Private identifying details for verification",
          {
            required: true,
            multiline: true,
          },
        )}
        <small className="wide">
          Only include item details such as hidden marks or contents. Never
          enter passwords, PINs, or payment details.
        </small>

        <div className="wide actions">
          <button type="submit" className="btn primary" disabled={submitting}>
            {submitting ? "Processing…" : "Submit report"}
          </button>
          <button type="button" className="btn" onClick={saveDraft}>
            Save draft
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              sessionStorage.removeItem(storageKey);
              setDraft({});
              setCoords(null);
              setStatusMessage("Draft removed.");
              if (fileInputRef.current) fileInputRef.current.value = "";
            }}
          >
            Clear draft
          </button>
        </div>

        <p className="wide" role="status" aria-live="polite">
          {statusMessage}
        </p>
      </form>
    </section>
  );
}
