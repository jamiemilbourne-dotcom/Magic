import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Platform, SafeAreaView, ScrollView, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View, Image } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { CameraView, useCameraPermissions } from "expo-camera";
import { extractTextFromImage } from "expo-text-extractor";

const PURPLE = "#B99AFF";
const BG = "#10101B";
const PANEL = "#1B1A2A";
const MUTED = "#A6A1B8";
const STORE = "magic-beyond-v1";

export default function App() {
  const [tab, setTab] = useState("Home");
  const [collection, setCollection] = useState([]);
  const [decks, setDecks] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const [deckName, setDeckName] = useState("");
  const [activeDeck, setActiveDeck] = useState(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [autoScanning, setAutoScanning] = useState(false);
  const cameraRef = useRef(null);
  const autoScanRef = useRef(false);
  const lastAutoCardRef = useRef(null);
  const missedAutoFramesRef = useRef(0);

  useEffect(() => {
    AsyncStorage.getItem(STORE).then(raw => {
      if (raw) {
        const saved = JSON.parse(raw);
        setCollection(saved.collection || []);
        setDecks(saved.decks || []);
      }
    }).catch(() => {}).finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    if (loaded) AsyncStorage.setItem(STORE, JSON.stringify({ collection, decks })).catch(() => {});
  }, [collection, decks, loaded]);

  const totalCards = collection.reduce((n, c) => n + c.qty, 0);
  const searchCards = async () => {
    if (!query.trim()) return;
    setSearching(true);
    try {
      const response = await fetch(
        "https://api.scryfall.com/cards/search?q=" +
        encodeURIComponent(query.trim()) +
        "&unique=cards&order=name",
        { headers: { "User-Agent": "MagicBeyond/1.0 (Android app)", "Accept": "application/json" } }
      );
      const data = await response.json();
      if (!response.ok) {
        setResults([]);
        Alert.alert("No cards found", data.details || "Try another card name.");
      } else {
        setResults(data.data || []);
        if (!data.data?.length) Alert.alert("No cards found", "Try another card name.");
      }
    } catch {
      Alert.alert("Search unavailable", "Check your internet connection and try again.");
    } finally {
      setSearching(false);
    }
  };

  const addToCollection = (card) => {
    setCollection(old => {
      const key = card.id;
      const found = old.find(c => c.id === key);
      if (found) return old.map(c => c.id === key ? { ...c, qty: c.qty + 1 } : c);
      return [...old, { id: key, name: card.name, set: card.set_name, image: card.image_uris?.small || card.card_faces?.[0]?.image_uris?.small || null, qty: 1 }];
    });
    Alert.alert("Added to collection", card.name + " was added.");
  };

  const changeQty = (id, delta) => setCollection(old => old.map(c => c.id === id ? { ...c, qty: Math.max(0, c.qty + delta) } : c).filter(c => c.qty > 0));

  const createDeck = () => {
    if (!deckName.trim()) return;
    const deck = { id: String(Date.now()), name: deckName.trim(), cards: [] };
    setDecks(old => [...old, deck]);
    setDeckName("");
    setActiveDeck(deck.id);
  };

  const addToDeck = (card) => {
    if (!activeDeck) return;
    setDecks(old => old.map(d => d.id === activeDeck ? { ...d, cards: [...d.cards, { id: card.id, name: card.name, qty: 1 }] } : d));
    Alert.alert("Deck updated", card.name + " added to decklist.");
  };


  const recognizeFromCamera = async () => {
    if (!cameraRef.current) return null;
    const photo = await cameraRef.current.takePictureAsync({ quality: 0.85, skipProcessing: false });
    if (!photo?.uri) return null;
    const lines = await extractTextFromImage(photo.uri);
    const candidates = (Array.isArray(lines) ? lines : [])
      .map(line => String(line).replace(/[^\\p{L}\\p{N}'’ -]/gu, " ").replace(/\\s+/g, " ").trim())
      .filter(line => line.length >= 3 && line.length <= 48)
      .slice(0, 8);
    for (const candidate of candidates) {
      try {
        const response = await fetch("https://api.scryfall.com/cards/named?fuzzy=" + encodeURIComponent(candidate), {
          headers: { "User-Agent": "MagicBeyond/1.0 (Android app)", "Accept": "application/json" }
        });
        if (response.ok) {
          const card = await response.json();
          if (card?.id && card?.name) return { card, candidate };
        }
      } catch {}
    }
    return { card: null, candidate: candidates[0] || "" };
  };

  const captureAndRecognize = async () => {
    if (scanning || autoScanning) return;
    setScanning(true);
    try {
      const result = await recognizeFromCamera();
      if (!result?.card) {
        if (result?.candidate) setQuery(result.candidate);
        Alert.alert("Couldn't identify that card", result?.candidate
          ? "I read some text, but couldn't match it. The best guess is in the search box."
          : "Try holding the full card steady with less glare.");
        return;
      }
      setQuery(result.card.name);
      setResults([result.card]);
      setCameraOn(false);
      Alert.alert("Card recognised", "Found " + result.card.name + ". Check the match below, then tap Add.");
    } catch (error) {
      Alert.alert("Scan failed", error?.message || "Try again with better lighting.");
    } finally {
      setScanning(false);
    }
  };

  const startAutoScan = async () => {
    if (autoScanRef.current || scanning) return;
    autoScanRef.current = true;
    lastAutoCardRef.current = null;
    missedAutoFramesRef.current = 0;
    setAutoScanning(true);
    while (autoScanRef.current) {
      setScanning(true);
      try {
        const result = await recognizeFromCamera();
        if (result?.card) {
          missedAutoFramesRef.current = 0;
          const card = result.card;
          setQuery(card.name);
          setResults([card]);
          if (lastAutoCardRef.current !== card.id) {
            lastAutoCardRef.current = card.id;
            setCollection(old => {
              const found = old.find(item => item.id === card.id);
              if (found) return old.map(item => item.id === card.id ? { ...item, qty: item.qty + 1 } : item);
              return [...old, {
                id: card.id, name: card.name, set: card.set_name,
                image: card.image_uris?.small || card.card_faces?.[0]?.image_uris?.small || null,
                qty: 1
              }];
            });
          }
        } else {
          missedAutoFramesRef.current += 1;
          if (missedAutoFramesRef.current >= 2) lastAutoCardRef.current = null;
        }
      } catch (error) {
        // Keep auto-scan running; the next frame may be clearer.
      } finally {
        setScanning(false);
      }
      if (autoScanRef.current) await new Promise(resolve => setTimeout(resolve, 1300));
    }
    setAutoScanning(false);
    setScanning(false);
  };

  const stopAutoScan = () => {
    autoScanRef.current = false;
    setAutoScanning(false);
  };

  const owned = (cardId) => collection.find(c => c.id === cardId)?.qty || 0;
  const active = decks.find(d => d.id === activeDeck);
  const missing = active?.cards.flatMap(card => {
    const need = Math.max(0, card.qty - owned(card.id));
    return need ? [{ ...card, need }] : [];
  }) || [];
  const deckTotal = active?.cards.reduce((n, c) => n + c.qty, 0) || 0;
  const deckOwned = active?.cards.reduce((n, c) => n + Math.min(c.qty, owned(c.id)), 0) || 0;

  const searchPanel = (forDeck = false) => (
    <View style={s.panel}>
      <Text style={s.sectionTitle}>{forDeck ? "Add cards to this deck" : "Find a Magic card"}</Text>
      <View style={s.searchRow}>
        <TextInput value={query} onChangeText={setQuery} onSubmitEditing={searchCards} placeholder="Search card name…" placeholderTextColor="#777386" style={s.input} />
        <TouchableOpacity style={s.primaryBtn} onPress={searchCards}><Text style={s.btnText}>Search</Text></TouchableOpacity>
      </View>
      {searching ? <ActivityIndicator color={PURPLE} /> : results.map(card => (
        <View key={card.id} style={s.resultRow}>
          {card.image_uris?.small || card.card_faces?.[0]?.image_uris?.small ? <Image source={{ uri: card.image_uris?.small || card.card_faces?.[0]?.image_uris?.small }} style={s.thumb} /> : null}
          <View style={{ flex: 1 }}>
            <Text style={s.cardName}>{card.name}</Text>
            <Text style={s.muted}>{card.set_name} · {card.type_line}</Text>
          </View>
          <TouchableOpacity style={s.smallBtn} onPress={() => forDeck ? addToDeck(card) : addToCollection(card)}><Text style={s.btnText}>＋ Add</Text></TouchableOpacity>
        </View>
      ))}
    </View>
  );

  const renderHome = () => (
    <ScrollView contentContainerStyle={s.content}>
      <View style={s.hero}>
        <Text style={s.brand}>MAGIC BEYOND</Text>
        <Text style={s.tagline}>YOUR COLLECTION. YOUR DECKS. YOUR MAGIC.</Text>
        <Text style={s.heroNote}>Your personal Commander collection companion.</Text>
      </View>
      <View style={s.stats}>
        <View style={s.stat}><Text style={s.statNum}>{totalCards}</Text><Text style={s.muted}>Cards owned</Text></View>
        <View style={s.stat}><Text style={s.statNum}>{collection.length}</Text><Text style={s.muted}>Unique cards</Text></View>
        <View style={s.stat}><Text style={s.statNum}>{decks.length}</Text><Text style={s.muted}>Decks</Text></View>
      </View>
      <TouchableOpacity style={s.feature} onPress={() => setTab("Scan")}><Text style={s.featureTitle}>✦  Scan a card</Text><Text style={s.muted}>Open the camera and add cards to your collection.</Text></TouchableOpacity>
      <TouchableOpacity style={s.feature} onPress={() => setTab("Decks")}><Text style={s.featureTitle}>⚔  Build a Commander deck</Text><Text style={s.muted}>Track the cards you own and the cards still needed.</Text></TouchableOpacity>
      <Text style={s.note}>Card information powered by Scryfall. Magic: The Gathering is owned by Wizards of the Coast.</Text>
    </ScrollView>
  );

  const renderScan = () => (
    <ScrollView contentContainerStyle={s.content}>
      <Text style={s.pageTitle}>Card Scanner</Text>
      <Text style={s.muted}>Take a photo and Magic Beyond will read the card title, look it up, and show you a match to confirm before adding it.</Text>
      {!cameraOn ? (
        <TouchableOpacity style={s.primaryWide} onPress={async () => {
          if (!permission?.granted) {
            const p = await requestPermission();
            if (!p.granted) { Alert.alert("Camera permission needed", "Allow camera access in Android settings to use the scanner."); return; }
          }
          setCameraOn(true);
        }}><Text style={s.btnText}>Open camera</Text></TouchableOpacity>
      ) : (
        <View style={s.cameraWrap}>
          {permission?.granted ? <CameraView ref={cameraRef} style={s.camera} facing="back" /> : <Text style={s.muted}>Waiting for camera permission…</Text>}
          <View style={s.searchRow}>
            <TouchableOpacity style={[s.primaryBtn, { flex: 1, alignItems: "center" }]} disabled={scanning || autoScanning} onPress={captureAndRecognize}><Text style={s.btnText}>{scanning && !autoScanning ? "Reading card…" : "Capture once"}</Text></TouchableOpacity>
            <TouchableOpacity style={[s.primaryBtn, { flex: 1, alignItems: "center" }]} disabled={scanning && !autoScanning} onPress={autoScanning ? stopAutoScan : startAutoScan}><Text style={s.btnText}>{autoScanning ? "Stop auto scan" : "Start auto scan"}</Text></TouchableOpacity>
          </View>
          <TouchableOpacity style={s.smallBtn} onPress={() => { stopAutoScan(); setCameraOn(false); }}><Text style={s.btnText}>Close camera</Text></TouchableOpacity>
          {scanning ? <ActivityIndicator color={PURPLE} /> : null}
          <Text style={s.muted}>{autoScanning ? "Auto scan is running. Show one card at a time; move it away before scanning another copy of the same card." : "Hold the full card in frame, keep the title clear, and avoid reflections."} Recognition runs on your phone.</Text>
        </View>
      )}
      {searchPanel(false)}
    </ScrollView>
  );

  const renderCollection = () => (
    <ScrollView contentContainerStyle={s.content}>
      <Text style={s.pageTitle}>My Collection</Text>
      <Text style={s.muted}>{totalCards} cards · {collection.length} unique printings</Text>
      {searchPanel(false)}
      {collection.length === 0 ? <Text style={s.empty}>Your collection is empty. Search for a card above to add your first one.</Text> : collection.map(card => (
        <View key={card.id} style={s.resultRow}>
          {card.image ? <Image source={{ uri: card.image }} style={s.thumb} /> : <View style={s.thumbPlaceholder} />}
          <View style={{ flex: 1 }}><Text style={s.cardName}>{card.name}</Text><Text style={s.muted}>{card.set} · Qty {card.qty}</Text></View>
          <TouchableOpacity style={s.qtyBtn} onPress={() => changeQty(card.id, -1)}><Text style={s.btnText}>−</Text></TouchableOpacity>
          <TouchableOpacity style={s.qtyBtn} onPress={() => changeQty(card.id, 1)}><Text style={s.btnText}>＋</Text></TouchableOpacity>
        </View>
      ))}
    </ScrollView>
  );

  const renderDecks = () => (
    <ScrollView contentContainerStyle={s.content}>
      <Text style={s.pageTitle}>Commander Decks</Text>
      <View style={s.panel}>
        <Text style={s.sectionTitle}>Create a deck</Text>
        <View style={s.searchRow}><TextInput value={deckName} onChangeText={setDeckName} placeholder="Deck name…" placeholderTextColor="#777386" style={s.input} /><TouchableOpacity style={s.primaryBtn} onPress={createDeck}><Text style={s.btnText}>Create</Text></TouchableOpacity></View>
      </View>
      {decks.map(deck => (
        <TouchableOpacity key={deck.id} style={[s.feature, activeDeck === deck.id && s.selected]} onPress={() => setActiveDeck(deck.id)}>
          <Text style={s.featureTitle}>{deck.name}</Text><Text style={s.muted}>{deck.cards.reduce((n,c) => n+c.qty,0)} cards in decklist</Text>
        </TouchableOpacity>
      ))}
      {active ? <>
        <View style={s.panel}>
          <Text style={s.sectionTitle}>{active.name}</Text>
          <Text style={s.progress}>{deckOwned} / {deckTotal} cards matched in your collection</Text>
          <Text style={s.muted}>{missing.reduce((n,c) => n+c.need,0)} cards still needed</Text>
          {missing.map(c => <Text key={c.id} style={s.missing}>• {c.need} × {c.name}</Text>)}
          {active.cards.map(c => <Text key={c.id + Math.random()} style={s.cardLine}>{c.qty} × {c.name}  ·  Owned: {owned(c.id)}</Text>)}
        </View>
        {searchPanel(true)}
      </> : <Text style={s.empty}>Create or select a deck to start building its list.</Text>}
    </ScrollView>
  );

  if (!loaded) return <SafeAreaView style={s.safe}><ActivityIndicator color={PURPLE} size="large" /></SafeAreaView>;
  return (
    <SafeAreaView style={s.safe}>
      <StatusBar barStyle="light-content" backgroundColor={BG} />
      <View style={s.top}><Text style={s.topBrand}>✦ MAGIC BEYOND</Text><Text style={s.topSub}>COMMANDER COLLECTION</Text></View>
      <View style={{ flex: 1 }}>
        {tab === "Home" ? renderHome() : tab === "Scan" ? renderScan() : tab === "Collection" ? renderCollection() : renderDecks()}
      </View>
      <View style={s.nav}>
        {["Home", "Scan", "Collection", "Decks"].map(item => <TouchableOpacity key={item} onPress={() => { stopAutoScan(); setTab(item); setCameraOn(false); }} style={s.navItem}><Text style={[s.navIcon, tab === item && s.activeNav]}>{item === "Home" ? "⌂" : item === "Scan" ? "▣" : item === "Collection" ? "▤" : "⚔"}</Text><Text style={[s.navText, tab === item && s.activeNav]}>{item}</Text></TouchableOpacity>)}
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: BG },
  top: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: "#302B43" },
  topBrand: { color: "#F6F0FF", fontSize: 18, fontWeight: "900", letterSpacing: 2 },
  topSub: { color: PURPLE, fontSize: 9, letterSpacing: 2, marginTop: 4 },
  content: { padding: 18, paddingBottom: 28, gap: 14 },
  hero: { padding: 22, borderRadius: 20, backgroundColor: "#24203A", borderWidth: 1, borderColor: "#51406F" },
  brand: { color: "#F5EFFF", fontSize: 27, fontWeight: "900", letterSpacing: 2, textAlign: "center" },
  tagline: { color: PURPLE, fontSize: 9, textAlign: "center", letterSpacing: 1.5, marginTop: 8 },
  heroNote: { color: "#D7CDEB", textAlign: "center", marginTop: 20 },
  stats: { flexDirection: "row", gap: 8 },
  stat: { flex: 1, backgroundColor: PANEL, borderRadius: 14, padding: 14, alignItems: "center" },
  statNum: { color: "#F8F3FF", fontSize: 26, fontWeight: "800" },
  muted: { color: MUTED, fontSize: 12, lineHeight: 18 },
  feature: { backgroundColor: PANEL, borderRadius: 14, padding: 17, borderWidth: 1, borderColor: "#302B43", gap: 6 },
  featureTitle: { color: "#F5F0FF", fontWeight: "800", fontSize: 16 },
  selected: { borderColor: PURPLE },
  pageTitle: { color: "#F5F0FF", fontSize: 25, fontWeight: "800" },
  panel: { backgroundColor: PANEL, padding: 15, borderRadius: 15, gap: 12, borderWidth: 1, borderColor: "#302B43" },
  sectionTitle: { color: "#F5F0FF", fontSize: 16, fontWeight: "800" },
  searchRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  input: { flex: 1, backgroundColor: "#11111C", color: "white", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 12, borderWidth: 1, borderColor: "#403752" },
  primaryBtn: { backgroundColor: "#7652A8", paddingHorizontal: 15, paddingVertical: 13, borderRadius: 10 },
  primaryWide: { backgroundColor: "#7652A8", padding: 16, borderRadius: 12, alignItems: "center" },
  btnText: { color: "white", fontWeight: "800" },
  resultRow: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: PANEL, padding: 10, borderRadius: 12, marginTop: 8 },
  thumb: { width: 43, height: 60, borderRadius: 5, resizeMode: "cover" },
  thumbPlaceholder: { width: 43, height: 60, backgroundColor: "#302B43", borderRadius: 5 },
  cardName: { color: "#F5F0FF", fontWeight: "700", fontSize: 13 },
  smallBtn: { backgroundColor: "#7652A8", padding: 10, borderRadius: 9 },
  qtyBtn: { backgroundColor: "#7652A8", width: 32, height: 34, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  empty: { color: MUTED, textAlign: "center", padding: 25, lineHeight: 22 },
  cameraWrap: { gap: 10, backgroundColor: PANEL, borderRadius: 14, padding: 10 },
  camera: { height: 320, borderRadius: 12, overflow: "hidden" },
  note: { color: "#777386", fontSize: 10, lineHeight: 16, marginTop: 8 },
  progress: { color: PURPLE, fontWeight: "800", fontSize: 15 },
  missing: { color: "#F2B7C2", fontSize: 13, marginTop: 5 },
  cardLine: { color: "#E5DDF2", fontSize: 12, marginTop: 5 },
  nav: { flexDirection: "row", justifyContent: "space-around", paddingVertical: 10, paddingBottom: Platform.OS === "android" ? 10 : 18, backgroundColor: "#171624", borderTopWidth: 1, borderTopColor: "#302B43" },
  navItem: { alignItems: "center", gap: 3, minWidth: 65 },
  navIcon: { color: "#8F879F", fontSize: 22 },
  navText: { color: "#8F879F", fontSize: 10 },
  activeNav: { color: PURPLE, fontWeight: "900" }
});
