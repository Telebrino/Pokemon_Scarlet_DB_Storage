import React, { useState, useEffect, useMemo } from 'react';
import { Search, ChevronLeft, ChevronRight, Download, Upload, Info, AlertCircle, Plus, X, Settings } from 'lucide-react';

// --- UTILITÁRIOS E DADOS DE TESTE (MOCKS) ---

const POKEMON_TYPES = ["Normal", "Fire", "Water", "Grass", "Electric", "Ice", "Fighting", "Poison", "Ground", "Flying", "Psychic", "Bug", "Rock", "Ghost", "Dragon", "Dark", "Steel", "Fairy", "Stellar"];
const NATURES = ["Hardy", "Lonely", "Brave", "Adamant", "Naughty", "Bold", "Docile", "Relaxed", "Impish", "Lax", "Timid", "Hasty", "Serious", "Jolly", "Naive", "Modest", "Mild", "Quiet", "Bashful", "Rash", "Calm", "Gentle", "Sassy", "Careful", "Quirky"];

// Gera um Pokémon com estrutura Gen 9
const createPokemon = (id, name, types, tera_type, level, gender, is_shiny, nature = "Modest", custom_ivs = null, custom_evs = null) => {
  const ivs = custom_ivs || { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 };
  const evs = custom_evs || { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
  const iv_total = Object.values(ivs).reduce((a, b) => Number(a) + Number(b), 0);
  
  return {
    id,
    name,
    form: "base",
    types,
    tera_type,
    level,
    gender,
    nature,
    ability: "Standard",
    held_item: null,
    moves: ["Tackle", "Growl"],
    marks: [],
    is_shiny,
    ivs,
    iv_total, 
    evs,
    sprites: {
      normal: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-ix/scarlet-violet/icons/${id}.png`,
      fallback_normal: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${id}.png`,
      shiny: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-ix/scarlet-violet/icons/shiny/${id}.png`,
      fallback_shiny: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/shiny/${id}.png`,
      large: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${is_shiny ? 'shiny/' : ''}${id}.png`
    }
  };
};

const INITIAL_MOCK_PARTY = [
  createPokemon(979, "Annihilape", ["Fighting", "Ghost"], "Ghost", 52, "M", false),
  createPokemon(197, "Umbreon", ["Dark"], "Dark", 54, "M", false),
  createPokemon(972, "Houndstone", ["Ghost"], "Ghost", 44, "M", false),
];

// --- MOTOR DE GERENCIAMENTO DO STORAGE ---

class StorageEngine {
  static generateEmptyJSON() {
    const storage = {
      metadata: {
        trainer_name: "Jogador SV",
        trainer_id: "892312",
        game_version: "Scarlet",
        export_date: new Date().toISOString()
      },
      boxes: []
    };

    for (let i = 0; i < 32; i++) {
      // Configuração modular limpa - sem caixas hardcoded
      let config = { filter_rules: {}, sort_by: null };

      let slots = [];
      for (let j = 0; j < 30; j++) {
        slots.push({ slot_id: j, is_empty: true, pokemon: null });
      }
      storage.boxes.push({ box_id: i + 1, name: `Box ${i + 1}`, config, slots });
    }
    return storage;
  }

  static validateRules(config, pokemon) {
    if (config.filter_rules?.type) {
      if (!pokemon.types.includes(config.filter_rules.type)) {
        return { valid: false, reason: `Requer tipo ${config.filter_rules.type}` };
      }
    }
    return { valid: true };
  }

  static applySorting(box) {
    if (box.config.sort_by) {
      const pokemons = box.slots.filter(s => !s.is_empty).map(s => s.pokemon);
      
      // Aplica a ordenação selecionada
      if (box.config.sort_by === "iv_total") {
        pokemons.sort((a, b) => b.iv_total - a.iv_total);
      } else if (box.config.sort_by === "level") {
        pokemons.sort((a, b) => b.level - a.level);
      } else if (box.config.sort_by === "name") {
        pokemons.sort((a, b) => a.name.localeCompare(b.name));
      }
      
      // Reconstrói os slots
      box.slots = [];
      for (let i = 0; i < 30; i++) {
        if (i < pokemons.length) {
          box.slots.push({ slot_id: i, is_empty: false, pokemon: pokemons[i] });
        } else {
          box.slots.push({ slot_id: i, is_empty: true, pokemon: null });
        }
      }
    }
  }

  static addPokemon(storage, boxIndex, pokemon) {
    const box = storage.boxes[boxIndex];
    const validation = this.validateRules(box.config, pokemon);
    
    if (!validation.valid) {
      throw new Error(`Regra violada na ${box.name}: ${validation.reason}`);
    }

    const emptySlotIndex = box.slots.findIndex(s => s.is_empty);
    if (emptySlotIndex === -1) {
      throw new Error(`${box.name} está cheia!`);
    }

    const newStorage = JSON.parse(JSON.stringify(storage)); // Deep copy
    newStorage.boxes[boxIndex].slots[emptySlotIndex] = {
      slot_id: emptySlotIndex,
      is_empty: false,
      pokemon: pokemon
    };

    this.applySorting(newStorage.boxes[boxIndex]);
    return newStorage;
  }
}

// --- COMPONENTES DA INTERFACE ---

export default function App() {
  const [storage, setStorage] = useState(null);
  const [party, setParty] = useState([]);
  const [currentBoxIndex, setCurrentBoxIndex] = useState(10); // Começa na Box 11 como na imagem
  const [selectedEntity, setSelectedEntity] = useState(null); // { type: 'party'|'box', index: number, data: pokemon }
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [message, setMessage] = useState({ text: "", type: "" });
  const [showJSON, setShowJSON] = useState(false);

  // Estados do Modal de Configuração de Box
  const [isBoxConfigOpen, setIsBoxConfigOpen] = useState(false);
  const [boxConfigForm, setBoxConfigForm] = useState({ sort_by: "", filter_type: "" });

  // Estados do Modal de Edição/Criação Modular
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalTarget, setModalTarget] = useState(null); // { type: 'party' | 'box', index: number }
  const [formData, setFormData] = useState({
    searchQuery: "", fetched: false, id: 1, name: "Bulbasaur", types: ["Grass", "Poison"],
    level: 50, gender: "M", is_shiny: false, nature: "Hardy", tera_type: "Normal",
    ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
    evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }
  });

  // Inicialização Mockada
  useEffect(() => {
    let initialStorage = StorageEngine.generateEmptyJSON();
    
    // Configura a Party Inicial com 6 slots exatos
    const initialParty = Array(6).fill(null).map((_, i) => ({ slot_id: i, is_empty: true, pokemon: null }));
    INITIAL_MOCK_PARTY.forEach((pkmn, i) => { initialParty[i] = { slot_id: i, is_empty: false, pokemon: pkmn }; });
    setParty(initialParty);
    setStorage(initialStorage);
  }, []);

  const handleBoxChange = (direction) => {
    if (direction === 'prev') setCurrentBoxIndex(prev => prev > 0 ? prev - 1 : 31);
    if (direction === 'next') setCurrentBoxIndex(prev => prev < 31 ? prev + 1 : 0);
    setSelectedEntity(null);
  };

  const showMsg = (text, type = "info") => {
    setMessage({ text, type });
    setTimeout(() => setMessage({ text: "", type: "" }), 4000);
  };

  const handleImportJSON = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const importedData = JSON.parse(event.target.result);
        if (importedData.metadata && importedData.boxes) {
          setStorage(importedData);
          setCurrentBoxIndex(0); // Volta para a primeira Box após importar
          setSelectedEntity(null);
          showMsg("Dados importados com sucesso!", "success");
        } else {
          throw new Error("Formato de JSON inválido para este PC.");
        }
      } catch (error) {
        showMsg("Erro ao ler o arquivo JSON: " + error.message, "error");
      }
    };
    reader.readAsText(file);
    // Limpa o input para permitir importar o mesmo arquivo novamente se necessário
    e.target.value = null;
  };

  const handleAddTestPokemon = (type) => {
    try {
      let newPkmn;
      if (type === 'fire') newPkmn = createPokemon(4, "Charmander", ["Fire"], "Fire", 5, "M", false);
      if (type === 'water') newPkmn = createPokemon(7, "Squirtle", ["Water"], "Water", 5, "M", false);
      
      const newStorage = StorageEngine.addPokemon(storage, currentBoxIndex, newPkmn);
      setStorage(newStorage);
      showMsg(`${newPkmn.name} adicionado com sucesso à ${storage.boxes[currentBoxIndex].name}!`, 'success');
    } catch (error) {
      showMsg(error.message, 'error');
    }
  };

  const handleSearch = (e) => {
    const val = e.target.value;
    setSearchQuery(val);
    
    if (val.length > 2) {
      const q = val.toLowerCase();
      const results = [];

      // 1. Pesquisar na Party
      party.forEach((slot, idx) => {
        if (!slot.is_empty && slot.pokemon.name.toLowerCase().includes(q)) {
          results.push({
            location: `Current Party`,
            pokemon: slot.pokemon,
            isParty: true,
            index: idx
          });
        }
      });

      // 2. Pesquisar nas Boxes
      storage.boxes.forEach((box, bIdx) => {
        box.slots.forEach((slot, sIdx) => {
          if (!slot.is_empty && slot.pokemon.name.toLowerCase().includes(q)) {
            results.push({
              location: `${box.name}, Slot ${sIdx + 1}`,
              pokemon: slot.pokemon,
              isParty: false,
              boxIndex: bIdx,
              index: sIdx
            });
          }
        });
      });

      setSearchResults(results);
    } else {
      setSearchResults([]);
    }
  };

  // --- FUNÇÕES DO MODAL MODULAR ---
  const openCreateModal = (type, index, existingPokemon = null) => {
    setModalTarget({ type, index });
    if (existingPokemon) {
      setFormData({
        searchQuery: existingPokemon.name, fetched: true, id: existingPokemon.id, 
        name: existingPokemon.name, types: existingPokemon.types, level: existingPokemon.level, 
        gender: existingPokemon.gender, is_shiny: existingPokemon.is_shiny, nature: existingPokemon.nature, 
        tera_type: existingPokemon.tera_type, ivs: { ...existingPokemon.ivs }, evs: { ...existingPokemon.evs }
      });
    } else {
      setFormData({
        searchQuery: "", fetched: false, id: 25, name: "Pikachu", types: ["Electric"],
        level: 50, gender: "M", is_shiny: false, nature: "Hardy", tera_type: "Electric",
        ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
        evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }
      });
    }
    setIsModalOpen(true);
  };

  const handleFetchPokeApi = async () => {
    if (!formData.searchQuery) return;
    try {
      const res = await fetch(`https://pokeapi.co/api/v2/pokemon/${formData.searchQuery.toLowerCase().trim()}`);
      if (!res.ok) throw new Error("Pokémon não encontrado na API!");
      const data = await res.json();
      
      const capitalizedName = data.name.charAt(0).toUpperCase() + data.name.slice(1);
      const types = data.types.map(t => t.type.name.charAt(0).toUpperCase() + t.type.name.slice(1));
      
      setFormData(prev => ({
        ...prev, id: data.id, name: capitalizedName, types: types, tera_type: types[0], fetched: true
      }));
      showMsg(`Dados de ${capitalizedName} importados!`, 'success');
    } catch (err) {
      showMsg(err.message, 'error');
    }
  };

  const handleSavePokemon = () => {
    if (!formData.fetched) {
      showMsg("Por favor, busque um Pokémon na PokéAPI primeiro.", "error");
      return;
    }

    const newPkmn = createPokemon(
      formData.id, formData.name, formData.types, formData.tera_type, 
      Number(formData.level), formData.gender, formData.is_shiny, formData.nature, 
      formData.ivs, formData.evs
    );

    if (modalTarget.type === 'party') {
      const newParty = [...party];
      newParty[modalTarget.index] = { slot_id: modalTarget.index, is_empty: false, pokemon: newPkmn };
      setParty(newParty);
      showMsg(`${newPkmn.name} adicionado à Party!`, 'success');
    } else if (modalTarget.type === 'box') {
      try {
        const box = storage.boxes[currentBoxIndex];
        const validation = StorageEngine.validateRules(box.config, newPkmn);
        if (!validation.valid) throw new Error(validation.reason);

        const newStorage = { ...storage };
        newStorage.boxes[currentBoxIndex].slots[modalTarget.index] = {
          slot_id: modalTarget.index, is_empty: false, pokemon: newPkmn
        };
        StorageEngine.applySorting(newStorage.boxes[currentBoxIndex]);
        setStorage(newStorage);
        showMsg(`${newPkmn.name} salvo na Box!`, 'success');
      } catch (err) {
        showMsg(err.message, 'error');
        return;
      }
    }
    setIsModalOpen(false);
  };

  const handleDeleteEntity = () => {
    if (modalTarget.type === 'party') {
      const newParty = [...party];
      newParty[modalTarget.index] = { slot_id: modalTarget.index, is_empty: true, pokemon: null };
      setParty(newParty);
    } else {
      const newStorage = { ...storage };
      newStorage.boxes[currentBoxIndex].slots[modalTarget.index] = { slot_id: modalTarget.index, is_empty: true, pokemon: null };
      setStorage(newStorage);
    }
    setSelectedEntity(null);
    setIsModalOpen(false);
    showMsg(`Pokémon removido com sucesso.`, 'info');
  };

  const handleFormChange = (section, field, value) => {
    if (section) {
      setFormData(prev => ({ ...prev, [section]: { ...prev[section], [field]: value } }));
    } else {
      setFormData(prev => ({ ...prev, [field]: value }));
    }
  };

  // --- FUNÇÕES DO MODAL DE CONFIGURAÇÃO DE BOX ---
  const openBoxConfig = () => {
    const currentConfig = storage.boxes[currentBoxIndex].config;
    setBoxConfigForm({
      sort_by: currentConfig.sort_by || "",
      filter_type: currentConfig.filter_rules.type || ""
    });
    setIsBoxConfigOpen(true);
  };

  const saveBoxConfig = () => {
    const newStorage = { ...storage };
    const box = newStorage.boxes[currentBoxIndex];

    box.config.sort_by = boxConfigForm.sort_by || null;

    if (boxConfigForm.filter_type) {
      box.config.filter_rules.type = boxConfigForm.filter_type;
    } else {
      delete box.config.filter_rules.type;
    }

    StorageEngine.applySorting(box); // Aplica ordenação imediata se configurada
    setStorage(newStorage);
    setIsBoxConfigOpen(false);
    showMsg(`Regras da ${box.name} atualizadas!`, 'success');
  };

  if (!storage) return <div className="min-h-screen bg-violet-900 text-white flex items-center justify-center">Carregando PC...</div>;

  const currentBox = storage.boxes[currentBoxIndex];
  const activePokemon = selectedEntity?.data;

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#8E79F3] via-[#A892F9] to-[#8E79F3] font-sans text-white select-none overflow-hidden flex flex-col">
      
      {/* Alertas */}
      {message.text && (
        <div className={`fixed top-4 right-4 z-50 px-4 py-2 rounded-lg shadow-lg flex items-center gap-2 border-2 ${message.type === 'error' ? 'bg-red-900 border-red-500' : 'bg-emerald-900 border-emerald-500'}`}>
          <AlertCircle size={18} />
          {message.text}
        </div>
      )}

      {/* HEADER TABS */}
      <div className="flex border-b-2 border-white/20 px-8 pt-4 bg-black/10">
        <div className="flex gap-8 text-lg font-semibold tracking-wide">
          <div className="pb-2 border-b-4 border-[#FFDF00] text-white">Party and Boxes</div>
        </div>
      </div>

      <div className="flex flex-1 p-4 gap-4 h-[calc(100vh-140px)]">
        
        {/* LADO ESQUERDO: CURRENT PARTY */}
        <div className="w-[320px] bg-black/20 rounded-2xl p-3 flex flex-col shadow-inner backdrop-blur-sm border border-white/10">
          <div className="flex justify-between items-center mb-3 px-2">
            <span className="font-bold text-lg">Current Party</span>
          </div>
          <div className="flex flex-col gap-2 flex-1">
            {party.map((slot, idx) => {
              if (slot.is_empty) {
                return (
                  <div key={idx} onClick={() => openCreateModal('party', idx)}
                    className="flex items-center p-2 rounded-xl cursor-pointer transition-all border-2 border-dashed border-white/20 bg-black/10 hover:bg-white/5 hover:border-white/50 h-[72px] justify-center text-white/40"
                  >
                    <Plus size={24} /> <span className="ml-2 text-sm font-bold">Empty Slot</span>
                  </div>
                )
              }
              const pkmn = slot.pokemon;
              return (
                <div 
                  key={idx}
                  onClick={() => setSelectedEntity({ type: 'party', index: idx, data: pkmn })}
                  onDoubleClick={() => openCreateModal('party', idx, pkmn)}
                  className={`flex items-center p-2 rounded-xl cursor-pointer transition-all border-2
                    ${selectedEntity?.type === 'party' && selectedEntity?.index === idx 
                      ? 'bg-[#FFDF00]/30 border-[#FFDF00] shadow-[0_0_10px_rgba(255,223,0,0.5)]' 
                      : 'bg-[#6D5DD3] border-transparent hover:bg-[#7D6DF3]'}`}
                  title="Duplo clique para editar"
                >
                  <div className="w-12 h-12 bg-black/20 rounded-full flex items-center justify-center mr-3 relative overflow-hidden">
                     <img 
                        src={pkmn.is_shiny ? pkmn.sprites.shiny : pkmn.sprites.normal} 
                        alt={pkmn.name} 
                        className="w-16 h-16 object-contain scale-[1.3] absolute top-[-5px]" 
                        onError={(e) => { e.target.onerror = null; e.target.src = pkmn.is_shiny ? pkmn.sprites.fallback_shiny : pkmn.sprites.fallback_normal; }}
                     />
                  </div>
                  <div className="flex-1">
                    <div className="text-sm font-bold text-white/90">Lv. {pkmn.level} {pkmn.gender === 'M' ? <span className="text-blue-300">♂</span> : pkmn.gender === 'F' ? <span className="text-pink-300">♀</span> : <span className="text-gray-300">⚪</span>}</div>
                    <div className="font-semibold text-base">{pkmn.name}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* CENTRO: BOX VIEW */}
        <div className="flex-1 flex flex-col max-w-[700px]">
          
          {/* Navegação da Box */}
          <div className="flex justify-between items-center mb-4 px-4 bg-black/20 rounded-full py-2 backdrop-blur-sm border border-white/10">
            <button onClick={() => handleBoxChange('prev')} className="bg-white/10 hover:bg-white/20 p-1 rounded font-bold px-3">L</button>
            <div className="flex flex-col items-center">
              <div className="flex items-center gap-2">
                <span className="text-xl font-bold">{currentBox.name}</span>
                <button onClick={openBoxConfig} className="text-white/50 hover:text-white transition-colors" title="Configurar Box">
                  <Settings size={18} />
                </button>
              </div>
              {currentBox.config.filter_rules.type && <span className="text-xs text-orange-300">Apenas tipo {currentBox.config.filter_rules.type}</span>}
              {currentBox.config.sort_by === 'iv_total' && <span className="text-xs text-green-300">Ordenado por IV Total</span>}
              {currentBox.config.sort_by === 'level' && <span className="text-xs text-green-300">Ordenado por Level</span>}
              {currentBox.config.sort_by === 'name' && <span className="text-xs text-green-300">Ordem Alfabética</span>}
            </div>
            <button onClick={() => handleBoxChange('next')} className="bg-white/10 hover:bg-white/20 p-1 rounded font-bold px-3">R</button>
          </div>

          {/* Grid da Box */}
          <div className="bg-black/20 rounded-2xl p-4 flex-1 shadow-inner backdrop-blur-sm border border-white/10 relative">
            <div className="grid grid-cols-6 grid-rows-5 gap-2 h-full">
              {currentBox.slots.map((slot, idx) => {
                const isSelected = selectedEntity?.type === 'box' && selectedEntity?.index === idx;
                return (
                  <div 
                    key={idx}
                    onClick={() => {
                      if (slot.is_empty) {
                        openCreateModal('box', idx);
                      } else {
                        setSelectedEntity({ type: 'box', index: idx, data: slot.pokemon });
                      }
                    }}
                    onDoubleClick={() => {
                      if (!slot.is_empty) openCreateModal('box', idx, slot.pokemon);
                    }}
                    title={slot.is_empty ? "Clique para adicionar" : "Duplo clique para editar"}
                    className={`relative rounded-lg flex items-center justify-center transition-all cursor-pointer border-2
                      ${isSelected ? 'bg-[#FFDF00]/40 border-[#FFDF00] z-10 scale-110 shadow-[0_0_15px_rgba(255,223,0,0.6)]' : 'bg-[#5B4BB2]/60 border-white/5 hover:bg-[#6C5DC7] hover:border-white/30'}
                    `}
                  >
                    {!slot.is_empty ? (
                      <div className="relative w-full h-full flex items-center justify-center">
                         <img 
                           src={slot.pokemon.is_shiny ? slot.pokemon.sprites.shiny : slot.pokemon.sprites.normal} 
                           alt={slot.pokemon.name} 
                           className="w-16 h-16 object-contain"
                           onError={(e) => { e.target.onerror = null; e.target.src = slot.pokemon.is_shiny ? slot.pokemon.sprites.fallback_shiny : slot.pokemon.sprites.fallback_normal; }}
                         />
                         {isSelected && (
                           <div className="absolute -top-3 w-0 h-0 border-l-[8px] border-r-[8px] border-t-[12px] border-l-transparent border-r-transparent border-t-[#00FFFF] animate-bounce" />
                         )}
                      </div>
                    ) : (
                      <div className="w-full h-full flex items-center justify-center opacity-0 hover:opacity-100 transition-opacity text-white/50">
                        <Plus size={20} />
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {/* Área de Busca e Controles do Box */}
          <div className="mt-4 flex gap-4 items-center">
             <div className="flex items-center bg-black/30 rounded-full px-4 py-2 flex-1 border border-white/20">
               <Search size={18} className="text-white/60 mr-2" />
               <input 
                 type="text" 
                 placeholder="Search Pokemon..." 
                 value={searchQuery}
                 onChange={handleSearch}
                 className="bg-transparent border-none outline-none text-white w-full placeholder-white/40"
               />
             </div>
             
             <div className="text-xs text-white/50 font-bold px-4">
                Tip: Clique duplo em um Pokémon para editá-lo.
             </div>
          </div>

          {/* Resultados da Busca Flutuantes */}
          {searchResults.length > 0 && (
             <div className="absolute bottom-24 left-1/2 transform -translate-x-1/2 w-[400px] bg-[#3B2D7C] border-2 border-white/30 rounded-xl shadow-2xl z-50 max-h-48 overflow-y-auto">
               <div className="p-2 text-sm font-bold border-b border-white/10 bg-black/20">Resultados da Busca:</div>
               {searchResults.map((res, i) => (
                 <div key={i} className="p-3 hover:bg-white/10 cursor-pointer flex justify-between items-center" onClick={() => {
                   if (res.isParty) {
                     setSelectedEntity({ type: 'party', index: res.index, data: res.pokemon });
                   } else {
                     setCurrentBoxIndex(res.boxIndex);
                     setSelectedEntity({ type: 'box', index: res.index, data: res.pokemon });
                   }
                   setSearchResults([]);
                   setSearchQuery("");
                 }}>
                   <div className="flex items-center gap-2">
                     <img src={res.pokemon.sprites.normal} className="w-8 h-8" alt={res.pokemon.name} />
                     <span>{res.pokemon.name}</span>
                   </div>
                   <span className="text-yellow-300 text-xs font-mono bg-black/30 px-2 py-1 rounded">{res.location}</span>
                 </div>
               ))}
             </div>
          )}

        </div>

        {/* LADO DIREITO: DETALHES (Painel Vazio ou Info) */}
        <div className="w-[320px] bg-black/20 rounded-2xl flex flex-col shadow-inner backdrop-blur-sm border border-white/10 overflow-hidden relative">
          {activePokemon ? (
            <div className="h-full flex flex-col">
              {/* Header Info */}
              <div className="bg-[#FFDF00] text-black p-3 flex justify-between items-center shadow-md z-10">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 bg-white/50 rounded-full flex items-center justify-center text-xs border border-black/20">#</div>
                  <span className="font-extrabold text-lg">{activePokemon.name}</span>
                </div>
                <div className="flex items-center gap-2 font-bold bg-white/40 px-3 py-1 rounded-full text-sm">
                  <span>Lv. {activePokemon.level}</span>
                  {activePokemon.gender === 'M' ? <span className="text-blue-600">♂</span> : <span className="text-pink-600">♀</span>}
                </div>
              </div>

              {/* Imagem Principal */}
              <div className="h-48 bg-gradient-to-b from-white/10 to-transparent flex items-center justify-center relative">
                {/* Efeito de background circular */}
                <div className="absolute w-32 h-32 bg-white/10 rounded-full blur-xl"></div>
                <img 
                  src={activePokemon.sprites.large} 
                  alt={activePokemon.name} 
                  className="h-40 object-contain drop-shadow-2xl z-10"
                  onError={(e) => { e.target.src = activePokemon.sprites.normal; e.target.className="h-24 object-contain scale-[2]" }} // Fallback
                />
              </div>

              {/* Status */}
              <div className="p-4 flex flex-col gap-3 flex-1 overflow-y-auto">
                <div className="flex gap-2">
                  <div className="flex-1 bg-black/30 rounded-lg p-2 flex items-center justify-center text-sm font-bold border border-white/5">
                    Type: <span className="ml-2 text-white/80">{activePokemon.types.join(', ')}</span>
                  </div>
                  <div className="flex-1 bg-black/30 rounded-lg p-2 flex items-center justify-center text-sm font-bold border border-[#00FFFF]/30">
                    Tera: <span className="ml-2 text-[#00FFFF]">{activePokemon.tera_type}</span>
                  </div>
                </div>

                <div className="bg-black/30 rounded-xl p-3 border border-white/5 mt-2">
                   <div className="text-xs text-white/50 uppercase tracking-widest mb-2 font-bold">Base Stats (IVs)</div>
                   <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                      <div className="flex justify-between"><span>HP</span> <span className="font-bold">{activePokemon.ivs.hp}</span></div>
                      <div className="flex justify-between"><span>Atk</span> <span className="font-bold">{activePokemon.ivs.atk}</span></div>
                      <div className="flex justify-between"><span>Def</span> <span className="font-bold">{activePokemon.ivs.def}</span></div>
                      <div className="flex justify-between"><span>SpA</span> <span className="font-bold">{activePokemon.ivs.spa}</span></div>
                      <div className="flex justify-between"><span>SpD</span> <span className="font-bold">{activePokemon.ivs.spd}</span></div>
                      <div className="flex justify-between"><span>Spe</span> <span className="font-bold">{activePokemon.ivs.spe}</span></div>
                   </div>
                   <div className="mt-2 pt-2 border-t border-white/10 flex justify-between text-xs font-bold text-yellow-300">
                      <span>Total IV Score</span>
                      <span>{activePokemon.iv_total}</span>
                   </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="h-full flex items-center justify-center relative opacity-20">
               {/* Marca d'agua de pokebola */}
               <div className="w-48 h-48 border-[16px] border-white rounded-full relative overflow-hidden">
                 <div className="absolute top-1/2 left-0 right-0 h-4 bg-white -mt-2"></div>
                 <div className="absolute top-1/2 left-1/2 w-12 h-12 bg-transparent border-8 border-white rounded-full -mt-6 -ml-6"></div>
               </div>
            </div>
          )}
        </div>

      </div>

      {/* FOOTER BARRA DE FERRAMENTAS */}
      <div className="bg-[#241B4E] p-3 px-8 flex justify-between items-center text-sm text-white/70">
        <div className="flex gap-6 items-center font-bold">
           <span className="text-white/40">PC Storage System Emulation</span>
        </div>
        
        <div className="flex gap-3">
          <label className="flex items-center gap-2 bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-full font-bold transition-colors cursor-pointer">
            <Upload size={16} /> Import JSON Data
            <input type="file" accept=".json" onChange={handleImportJSON} className="hidden" />
          </label>
          <button 
            onClick={() => setShowJSON(true)}
            className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 rounded-full font-bold transition-colors"
          >
            <Download size={16} /> Export JSON Data
          </button>
        </div>
      </div>

      {/* MODAL DE CRIAÇÃO / EDIÇÃO DE POKÉMON */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 w-full max-w-2xl rounded-2xl flex flex-col border border-white/20 shadow-2xl overflow-hidden max-h-[90vh]">
            <div className="flex justify-between items-center p-4 border-b border-white/10 bg-slate-800">
              <h2 className="text-xl font-bold text-white flex items-center gap-2">
                <Plus className="text-emerald-400" /> {formData.fetched ? `Configurar ${formData.name}` : "Adicionar Pokémon"}
              </h2>
              <button onClick={() => setIsModalOpen(false)} className="text-white/50 hover:text-white"><X size={24} /></button>
            </div>
            
            <div className="p-6 overflow-y-auto flex-1 text-sm">
              {/* Etapa 1: Busca na API */}
              <div className="flex gap-2 mb-6 bg-black/20 p-4 rounded-xl border border-white/5">
                <div className="flex-1">
                  <label className="block text-xs text-white/50 font-bold mb-1 uppercase">Pokedex ID ou Nome (Inglês)</label>
                  <input 
                    type="text" 
                    value={formData.searchQuery}
                    onChange={(e) => handleFormChange(null, 'searchQuery', e.target.value)}
                    placeholder="Ex: 25, pikachu, ogerpon..."
                    className="w-full bg-slate-800 text-white border border-white/20 rounded-lg px-3 py-2 outline-none focus:border-emerald-400"
                  />
                </div>
                <button 
                  onClick={handleFetchPokeApi}
                  className="mt-5 bg-[#5B4BB2] hover:bg-[#6C5DC7] text-white px-4 py-2 rounded-lg font-bold transition-colors"
                >
                  Buscar API
                </button>
              </div>

              {formData.fetched && (
                <div className="space-y-6 animate-fadeIn">
                  
                  {/* Etapa 2: Dados Básicos */}
                  <div className="grid grid-cols-4 gap-4 bg-black/20 p-4 rounded-xl border border-white/5">
                    <div>
                      <label className="block text-xs text-white/50 font-bold mb-1 uppercase">Level</label>
                      <input type="number" min="1" max="100" value={formData.level} onChange={(e) => handleFormChange(null, 'level', e.target.value)} className="w-full bg-slate-800 text-white border border-white/20 rounded-lg px-3 py-2" />
                    </div>
                    <div>
                      <label className="block text-xs text-white/50 font-bold mb-1 uppercase">Gender</label>
                      <select value={formData.gender} onChange={(e) => handleFormChange(null, 'gender', e.target.value)} className="w-full bg-slate-800 text-white border border-white/20 rounded-lg px-3 py-2">
                        <option value="M">Male (♂)</option>
                        <option value="F">Female (♀)</option>
                        <option value="N">None</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-white/50 font-bold mb-1 uppercase">Shiny</label>
                      <label className="flex items-center h-[38px] px-3 bg-slate-800 rounded-lg border border-white/20 cursor-pointer">
                        <input type="checkbox" checked={formData.is_shiny} onChange={(e) => handleFormChange(null, 'is_shiny', e.target.checked)} className="mr-2 w-4 h-4 accent-emerald-500" /> Yes
                      </label>
                    </div>
                    <div className="flex items-center justify-center">
                       <img src={formData.is_shiny ? `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/shiny/${formData.id}.png` : `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${formData.id}.png`} alt="preview" className="h-16 w-16" />
                    </div>
                  </div>

                  {/* Etapa 3: Metadados SV */}
                  <div className="grid grid-cols-2 gap-4 bg-black/20 p-4 rounded-xl border border-white/5">
                    <div>
                      <label className="block text-xs text-white/50 font-bold mb-1 uppercase">Nature</label>
                      <select value={formData.nature} onChange={(e) => handleFormChange(null, 'nature', e.target.value)} className="w-full bg-slate-800 text-white border border-white/20 rounded-lg px-3 py-2">
                        {NATURES.map(n => <option key={n} value={n}>{n}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-white/50 font-bold mb-1 uppercase">Tera Type</label>
                      <select value={formData.tera_type} onChange={(e) => handleFormChange(null, 'tera_type', e.target.value)} className="w-full bg-slate-800 text-white border border-white/20 rounded-lg px-3 py-2">
                        {POKEMON_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                      </select>
                    </div>
                  </div>

                  {/* Etapa 4: IVs e EVs */}
                  <div className="grid grid-cols-2 gap-6 bg-black/20 p-4 rounded-xl border border-white/5">
                    {/* IVS */}
                    <div>
                      <div className="text-xs text-yellow-400 font-bold mb-2 uppercase flex justify-between">
                        <span>IVs (0-31)</span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {['hp', 'atk', 'def', 'spa', 'spd', 'spe'].map(stat => (
                          <div key={`iv-${stat}`} className="flex items-center gap-2">
                            <span className="w-8 text-xs text-white/70 uppercase">{stat}</span>
                            <input type="number" min="0" max="31" value={formData.ivs[stat]} onChange={(e) => handleFormChange('ivs', stat, e.target.value)} className="w-full bg-slate-800 text-white border border-white/20 rounded text-center py-1" />
                          </div>
                        ))}
                      </div>
                    </div>
                    {/* EVS */}
                    <div>
                      <div className="text-xs text-[#00FFFF] font-bold mb-2 uppercase flex justify-between">
                        <span>EVs (0-252)</span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {['hp', 'atk', 'def', 'spa', 'spd', 'spe'].map(stat => (
                          <div key={`ev-${stat}`} className="flex items-center gap-2">
                            <span className="w-8 text-xs text-white/70 uppercase">{stat}</span>
                            <input type="number" min="0" max="252" value={formData.evs[stat]} onChange={(e) => handleFormChange('evs', stat, e.target.value)} className="w-full bg-slate-800 text-white border border-white/20 rounded text-center py-1" />
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                </div>
              )}
            </div>
            
            <div className="p-4 border-t border-white/10 bg-slate-800 flex justify-between">
              {formData.fetched && selectedEntity ? (
                <button onClick={handleDeleteEntity} className="bg-red-600 hover:bg-red-500 text-white px-6 py-2 rounded-lg font-bold">Release (Deletar)</button>
              ) : <div></div>}
              
              <div className="flex gap-2">
                <button onClick={() => setIsModalOpen(false)} className="bg-white/10 hover:bg-white/20 text-white px-6 py-2 rounded-lg font-bold">Cancelar</button>
                <button onClick={handleSavePokemon} className="bg-emerald-600 hover:bg-emerald-500 text-white px-6 py-2 rounded-lg font-bold">Salvar no Slot</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL JSON (Apenas para visualização da estrutura solicitada) */}
      {showJSON && (
        <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-8">
          <div className="bg-slate-900 w-full max-w-4xl h-full rounded-2xl flex flex-col border border-white/20 shadow-2xl overflow-hidden">
            <div className="flex justify-between items-center p-4 border-b border-white/10 bg-slate-800">
              <h2 className="text-xl font-bold flex items-center gap-2"><Download /> Estrutura JSON Exportada</h2>
              <button onClick={() => setShowJSON(false)} className="text-white hover:text-red-400 font-bold px-4">FECHAR</button>
            </div>
            <div className="flex-1 p-4 overflow-auto">
              <pre className="text-xs text-green-400 font-mono">
                {JSON.stringify(storage, null, 2)}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* MODAL CONFIGURAÇÃO DA BOX */}
      {isBoxConfigOpen && (
        <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 w-full max-w-sm rounded-2xl flex flex-col border border-white/20 shadow-2xl overflow-hidden">
            <div className="flex justify-between items-center p-4 border-b border-white/10 bg-slate-800">
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Settings size={20} className="text-emerald-400" /> Configurar {currentBox.name}
              </h2>
              <button onClick={() => setIsBoxConfigOpen(false)} className="text-white/50 hover:text-white"><X size={20} /></button>
            </div>
            
            <div className="p-6 space-y-4">
              {/* Ordenação Automática */}
              <div>
                <label className="block text-xs text-white/50 font-bold mb-1 uppercase">Ordenação Automática</label>
                <select 
                  value={boxConfigForm.sort_by} 
                  onChange={(e) => setBoxConfigForm({...boxConfigForm, sort_by: e.target.value})}
                  className="w-full bg-slate-800 text-white border border-white/20 rounded-lg px-3 py-2 outline-none"
                >
                  <option value="">Nenhuma (Manual)</option>
                  <option value="name">Ordem Alfabética (A-Z)</option>
                  <option value="level">Level (Maior p/ Menor)</option>
                  <option value="iv_total">IV Total (Maior p/ Menor)</option>
                </select>
                <p className="text-[10px] text-white/40 mt-1">O sistema organizará os Pokémon automaticamente de acordo com esta regra.</p>
              </div>

              {/* Filtro de Tipos */}
              <div>
                <label className="block text-xs text-white/50 font-bold mb-1 uppercase">Filtro de Tipo Exclusivo</label>
                <select 
                  value={boxConfigForm.filter_type} 
                  onChange={(e) => setBoxConfigForm({...boxConfigForm, filter_type: e.target.value})}
                  className="w-full bg-slate-800 text-white border border-white/20 rounded-lg px-3 py-2 outline-none"
                >
                  <option value="">Aceitar Qualquer Tipo</option>
                  {POKEMON_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
                <p className="text-[10px] text-white/40 mt-1">Ao definir um tipo, a box rejeitará Pokémon que não o possuam ao tentar salvá-los nela.</p>
              </div>
            </div>
            
            <div className="p-4 border-t border-white/10 bg-slate-800 flex justify-end gap-2">
              <button onClick={() => setIsBoxConfigOpen(false)} className="bg-white/10 hover:bg-white/20 text-white px-4 py-2 rounded-lg font-bold text-sm">Cancelar</button>
              <button onClick={saveBoxConfig} className="bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 rounded-lg font-bold text-sm">Aplicar Regras</button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}