import React, { useEffect, useState } from "react";
import axios from "axios";

const API_URL = process.env.REACT_APP_API_URL || "http://localhost:5000/api/items";

function App() {
  const [items, setItems] = useState([]);
  const [form, setForm] = useState({ name: "", description: "", quantity: "" });
  const [editingId, setEditingId] = useState(null);
  const [status, setStatus] = useState({ message: "", type: "" });
  // "connected" | "reconnecting" | "disconnected"
  const [connection, setConnection] = useState("connected");
  const retryingRef = React.useRef(false);

  // Fetches items. On failure it does NOT clear the existing list (so the
  // user keeps seeing last-known-good data instead of a blank page) and
  // schedules a retry with backoff until it succeeds again. A ref flag
  // stops the background poll below from stacking a second retry chain on
  // top of one that's already backing off.
  const fetchItems = async (retryDelay = 1000) => {
    try {
      const res = await axios.get(API_URL, { timeout: 4000 });
      setItems(res.data);
      setConnection("connected");
      setStatus({ message: "", type: "" });
      retryingRef.current = false;
    } catch (err) {
      setConnection((prev) => (prev === "connected" ? "reconnecting" : "disconnected"));
      setStatus({
        message:
          "Lost connection to the API/replica set (likely a primary election in progress). Retrying...",
        type: "error",
      });
      if (retryingRef.current) return; // a retry chain is already running
      retryingRef.current = true;
      const scheduleRetry = (delay) => {
        setTimeout(async () => {
          try {
            const res = await axios.get(API_URL, { timeout: 4000 });
            setItems(res.data);
            setConnection("connected");
            setStatus({ message: "", type: "" });
            retryingRef.current = false;
          } catch (e) {
            // Exponential backoff, capped at 8s, so we don't hammer the API
            // while the replica set is electing a new primary.
            scheduleRetry(Math.min(delay * 1.5, 8000));
          }
        }, delay);
      };
      scheduleRetry(retryDelay);
    }
  };

  useEffect(() => {
    fetchItems();
    // Also poll periodically in the background so the list heals itself
    // even if no user action triggers a refetch.
    const interval = setInterval(() => {
      if (!retryingRef.current) fetchItems();
    }, 5000);
    return () => clearInterval(interval);
  }, []);

  const resetForm = () => {
    setForm({ name: "", description: "", quantity: "" });
    setEditingId(null);
  };

  const handleChange = (e) => {
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      setStatus({ message: "Name is required", type: "error" });
      return;
    }
    const payload = {
      name: form.name,
      description: form.description,
      quantity: Number(form.quantity) || 0,
    };
    try {
      if (editingId) {
        await axios.put(`${API_URL}/${editingId}`, payload);
        setStatus({ message: "Item updated", type: "ok" });
      } else {
        await axios.post(API_URL, payload);
        setStatus({ message: "Item created", type: "ok" });
      }
      resetForm();
      fetchItems();
    } catch (err) {
      setStatus({ message: "Request failed: " + err.message, type: "error" });
    }
  };

  const handleEdit = (item) => {
    setForm({
      name: item.name,
      description: item.description || "",
      quantity: item.quantity || 0,
    });
    setEditingId(item._id);
  };

  const handleDelete = async (id) => {
    try {
      await axios.delete(`${API_URL}/${id}`);
      setStatus({ message: "Item deleted", type: "ok" });
      fetchItems();
    } catch (err) {
      setStatus({ message: "Delete failed: " + err.message, type: "error" });
    }
  };

  return (
    <div className="container">
      <h1>Item Manager</h1>
      <p className="subtitle">
        MERN CRUD demo backed by a 3-node MongoDB replica set (mongoSet)
      </p>

      {connection !== "connected" && (
        <p className="status error">
          ⚠ {connection === "reconnecting" ? "Reconnecting to the API..." : "Disconnected — retrying..."}{" "}
          Showing last known data below.
        </p>
      )}
      {status.message && connection === "connected" && (
        <p className={`status ${status.type}`}>{status.message}</p>
      )}

      <form onSubmit={handleSubmit}>
        <input
          name="name"
          placeholder="Name"
          value={form.name}
          onChange={handleChange}
        />
        <input
          name="description"
          placeholder="Description"
          value={form.description}
          onChange={handleChange}
        />
        <input
          name="quantity"
          type="number"
          placeholder="Quantity"
          value={form.quantity}
          onChange={handleChange}
        />
        <button type="submit">{editingId ? "Update" : "Add"}</button>
        {editingId && (
          <button type="button" className="secondary" onClick={resetForm}>
            Cancel
          </button>
        )}
      </form>

      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Description</th>
            <th>Qty</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item._id}>
              <td>{item.name}</td>
              <td>{item.description}</td>
              <td>{item.quantity}</td>
              <td className="actions">
                <button onClick={() => handleEdit(item)}>Edit</button>
                <button className="danger" onClick={() => handleDelete(item._id)}>
                  Delete
                </button>
              </td>
            </tr>
          ))}
          {items.length === 0 && (
            <tr>
              <td colSpan="4">No items yet. Add one above.</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export default App;
