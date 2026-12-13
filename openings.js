// Comprehensive ECO Chess Openings Database & Book Move Detector
// Uses Standard Algebraic Notation (SAN) move sequences.

const CHESS_OPENINGS = [
    // =====================================================
    // A00 - A39: FLANK OPENINGS (English, Reti, Bird, etc.)
    // =====================================================
    { eco: 'A00', name: "Anderssen's Opening", moves: ['a3'], isBook: false },
    { eco: 'A00', name: "Ware Opening", moves: ['a4'], isBook: false },
    { eco: 'A00', name: "Polish Opening (Orangutan)", moves: ['b4'], isBook: true },
    { eco: 'A00', name: "Saragossa Opening", moves: ['c3'], isBook: true },
    { eco: 'A00', name: "Mieses Opening", moves: ['d3'], isBook: false },
    { eco: 'A00', name: "Van't Kruijs Opening", moves: ['e3'], isBook: true },
    { eco: 'A00', name: "Barnes Opening", moves: ['f3'], isBook: false },
    { eco: 'A00', name: "Grob's Attack", moves: ['g4'], isBook: false },
    { eco: 'A00', name: "Clemenz Opening", moves: ['h3'], isBook: false },
    { eco: 'A00', name: "Desprez Opening", moves: ['h4'], isBook: false },
    { eco: 'A00', name: "Durkin Opening", moves: ['Na3'], isBook: false },
    { eco: 'A00', name: "Amar Opening", moves: ['Nh3'], isBook: false },
    { eco: 'A00', name: "King's Fianchetto Opening (Benko)", moves: ['g3'], isBook: true },
    { eco: 'A00', name: "Dunst Opening", moves: ['Nc3'], isBook: true },
    { eco: 'A01', name: "Nimzo-Larsen Attack", moves: ['b3'], isBook: true },
    { eco: 'A01', name: "Nimzo-Larsen Attack: Classical", moves: ['b3', 'e5', 'Bb2'], isBook: true },
    { eco: 'A02', name: "Bird's Opening", moves: ['f4'], isBook: true },
    { eco: 'A03', name: "Bird's Opening: Dutch Variation", moves: ['f4', 'd5'], isBook: true },
    { eco: 'A04', name: "Réti Opening", moves: ['Nf3'], isBook: true },
    { eco: 'A05', name: "Réti Opening: King's Indian Attack", moves: ['Nf3', 'Nf6', 'g3'], isBook: true },
    { eco: 'A06', name: "Réti Opening: Old Indian / Tennison", moves: ['Nf3', 'd5'], isBook: true },
    { eco: 'A07', name: "King's Indian Attack", moves: ['Nf3', 'd5', 'g3'], isBook: true },
    { eco: 'A09', name: "Réti Opening: Advance Variation", moves: ['Nf3', 'd5', 'c4'], isBook: true },
    { eco: 'A09', name: "Réti Opening: Accepted", moves: ['Nf3', 'd5', 'c4', 'dxc4'], isBook: true },
    { eco: 'A10', name: "English Opening", moves: ['c4'], isBook: true },
    { eco: 'A13', name: "English Opening: Agincourt Defense", moves: ['c4', 'e6'], isBook: true },
    { eco: 'A15', name: "English Opening: Anglo-Indian Defense", moves: ['c4', 'Nf6'], isBook: true },
    { eco: 'A16', name: "English Opening: Anglo-Indian", moves: ['c4', 'Nf6', 'Nc3'], isBook: true },
    { eco: 'A20', name: "English Opening: King's English", moves: ['c4', 'e5'], isBook: true },
    { eco: 'A21', name: "English Opening: Reversed Sicilian", moves: ['c4', 'e5', 'Nc3'], isBook: true },
    { eco: 'A22', name: "English Opening: Bremen System", moves: ['c4', 'e5', 'Nc3', 'Nf6', 'g3'], isBook: true },
    { eco: 'A25', name: "English Opening: Closed", moves: ['c4', 'e5', 'Nc3', 'Nc6'], isBook: true },
    { eco: 'A30', name: "English Opening: Symmetrical Variation", moves: ['c4', 'c5'], isBook: true },
    { eco: 'A34', name: "English Opening: Symmetrical Four Knights", moves: ['c4', 'c5', 'Nc3', 'Nf6', 'Nf3', 'Nc6'], isBook: true },

    // =====================================================
    // A40 - A99: QUEEN'S PAWN, INDIAN, BENONI, DUTCH
    // =====================================================
    { eco: 'A40', name: "Queen's Pawn Game", moves: ['d4'], isBook: true },
    { eco: 'A40', name: "Queen's Pawn Game: Horwitz Defense", moves: ['d4', 'e6'], isBook: true },
    { eco: 'A40', name: "Englund Gambit", moves: ['d4', 'e5'], isBook: false },
    { eco: 'A41', name: "Queen's Pawn Game: Wade / Modern", moves: ['d4', 'd6'], isBook: true },
    { eco: 'A43', name: "Old Benoni Defense", moves: ['d4', 'c5'], isBook: true },
    { eco: 'A45', name: "Indian Defense", moves: ['d4', 'Nf6'], isBook: true },
    { eco: 'A45', name: "Trompowsky Attack", moves: ['d4', 'Nf6', 'Bg5'], isBook: true },
    { eco: 'A46', name: "Indian Defense: Torre Attack", moves: ['d4', 'Nf6', 'Nf3', 'e6', 'Bg5'], isBook: true },
    { eco: 'A46', name: "London System (vs Indian)", moves: ['d4', 'Nf6', 'Nf3', 'e6', 'Bf4'], isBook: true },
    { eco: 'A46', name: "London System", moves: ['d4', 'Nf6', 'Bf4'], isBook: true },
    { eco: 'A48', name: "London System: East Indian", moves: ['d4', 'Nf6', 'Nf3', 'g6', 'Bf4'], isBook: true },
    { eco: 'A50', name: "Indian Defense: Normal Variation", moves: ['d4', 'Nf6', 'c4'], isBook: true },
    { eco: 'A51', name: "Budapest Gambit", moves: ['d4', 'Nf6', 'c4', 'e5'], isBook: true },
    { eco: 'A52', name: "Budapest Gambit: Accepted", moves: ['d4', 'Nf6', 'c4', 'e5', 'dxe5', 'Ng4'], isBook: true },
    { eco: 'A53', name: "Old Indian Defense", moves: ['d4', 'Nf6', 'c4', 'd6'], isBook: true },
    { eco: 'A56', name: "Benoni Defense", moves: ['d4', 'Nf6', 'c4', 'c5'], isBook: true },
    { eco: 'A57', name: "Benko Gambit", moves: ['d4', 'Nf6', 'c4', 'c5', 'd5', 'b5'], isBook: true },
    { eco: 'A60', name: "Modern Benoni", moves: ['d4', 'Nf6', 'c4', 'c5', 'd5', 'e6'], isBook: true },
    { eco: 'A70', name: "Modern Benoni: Classical", moves: ['d4', 'Nf6', 'c4', 'c5', 'd5', 'e6', 'Nc3', 'exd5', 'cxd5', 'd6', 'e4', 'g6', 'Nf3'], isBook: true },
    { eco: 'A80', name: "Dutch Defense", moves: ['d4', 'f5'], isBook: true },
    { eco: 'A81', name: "Dutch Defense: Fianchetto", moves: ['d4', 'f5', 'g3'], isBook: true },
    { eco: 'A84', name: "Dutch Defense: Classical", moves: ['d4', 'f5', 'c4', 'Nf6'], isBook: true },
    { eco: 'A87', name: "Dutch Defense: Leningrad Variation", moves: ['d4', 'f5', 'c4', 'Nf6', 'g3', 'g6', 'Bg2', 'Bg7'], isBook: true },
    { eco: 'A90', name: "Dutch Defense: Stonewall Variation", moves: ['d4', 'f5', 'c4', 'Nf6', 'g3', 'e6', 'Bg2', 'd5'], isBook: true },

    // =====================================================
    // B00 - B19: KING'S PAWN SEMI-OPEN (Scandinavian, Alekhine, Pirc, Caro-Kann)
    // =====================================================
    { eco: 'B00', name: "King's Pawn Game", moves: ['e4'], isBook: true },
    { eco: 'B00', name: "Owen's Defense", moves: ['e4', 'b6'], isBook: true },
    { eco: 'B00', name: "Nimzowitsch Defense", moves: ['e4', 'Nc6'], isBook: true },
    { eco: 'B01', name: "Scandinavian Defense", moves: ['e4', 'd5'], isBook: true },
    { eco: 'B01', name: "Scandinavian Defense: Mieses-Kotroc", moves: ['e4', 'd5', 'exd5', 'Qxd5'], isBook: true },
    { eco: 'B01', name: "Scandinavian Defense: Modern", moves: ['e4', 'd5', 'exd5', 'Nf6'], isBook: true },
    { eco: 'B01', name: "Scandinavian Defense: Main Line", moves: ['e4', 'd5', 'exd5', 'Qxd5', 'Nc3', 'Qa5'], isBook: true },
    { eco: 'B02', name: "Alekhine's Defense", moves: ['e4', 'Nf6'], isBook: true },
    { eco: 'B03', name: "Alekhine's Defense: Four Pawns Attack", moves: ['e4', 'Nf6', 'e5', 'Nd5', 'd4', 'd6', 'c4', 'Nb6', 'f4'], isBook: true },
    { eco: 'B06', name: "Modern Defense", moves: ['e4', 'g6'], isBook: true },
    { eco: 'B06', name: "Modern Defense: Standard", moves: ['e4', 'g6', 'd4', 'Bg7'], isBook: true },
    { eco: 'B07', name: "Pirc Defense", moves: ['e4', 'd6', 'd4', 'Nf6'], isBook: true },
    { eco: 'B07', name: "Pirc Defense: Classical", moves: ['e4', 'd6', 'd4', 'Nf6', 'Nc3', 'g6'], isBook: true },
    { eco: 'B09', name: "Pirc Defense: Austrian Attack", moves: ['e4', 'd6', 'd4', 'Nf6', 'Nc3', 'g6', 'f4'], isBook: true },
    { eco: 'B10', name: "Caro-Kann Defense", moves: ['e4', 'c6'], isBook: true },
    { eco: 'B11', name: "Caro-Kann Defense: Two Knights Attack", moves: ['e4', 'c6', 'Nc3', 'd5', 'Nf3'], isBook: true },
    { eco: 'B12', name: "Caro-Kann Defense: Main Line", moves: ['e4', 'c6', 'd4', 'd5'], isBook: true },
    { eco: 'B12', name: "Caro-Kann Defense: Advance Variation", moves: ['e4', 'c6', 'd4', 'd5', 'e5'], isBook: true },
    { eco: 'B13', name: "Caro-Kann Defense: Exchange Variation", moves: ['e4', 'c6', 'd4', 'd5', 'exd5', 'cxd5'], isBook: true },
    { eco: 'B13', name: "Caro-Kann Defense: Panov Attack", moves: ['e4', 'c6', 'd4', 'd5', 'exd5', 'cxd5', 'c4'], isBook: true },
    { eco: 'B15', name: "Caro-Kann Defense: Tartakower", moves: ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Nf6'], isBook: true },
    { eco: 'B17', name: "Caro-Kann Defense: Karpov Variation", moves: ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Nd7'], isBook: true },
    { eco: 'B18', name: "Caro-Kann Defense: Classical Variation", moves: ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Bf5'], isBook: true },

    // =====================================================
    // B20 - B99: SICILIAN DEFENSE
    // =====================================================
    { eco: 'B20', name: "Sicilian Defense", moves: ['e4', 'c5'], isBook: true },
    { eco: 'B21', name: "Sicilian Defense: Smith-Morra Gambit", moves: ['e4', 'c5', 'd4', 'cxd4', 'c3'], isBook: true },
    { eco: 'B22', name: "Sicilian Defense: Alapin Variation", moves: ['e4', 'c5', 'c3'], isBook: true },
    { eco: 'B23', name: "Sicilian Defense: Closed", moves: ['e4', 'c5', 'Nc3'], isBook: true },
    { eco: 'B25', name: "Sicilian Defense: Closed Grand Prix", moves: ['e4', 'c5', 'Nc3', 'Nc6', 'f4'], isBook: true },
    { eco: 'B27', name: "Sicilian Defense: Open", moves: ['e4', 'c5', 'Nf3'], isBook: true },
    { eco: 'B30', name: "Sicilian Defense: Old Sicilian", moves: ['e4', 'c5', 'Nf3', 'Nc6'], isBook: true },
    { eco: 'B30', name: "Sicilian Defense: Rossolimo Variation", moves: ['e4', 'c5', 'Nf3', 'Nc6', 'Bb5'], isBook: true },
    { eco: 'B32', name: "Sicilian Defense: Open (2...Nc6)", moves: ['e4', 'c5', 'Nf3', 'Nc6', 'd4', 'cxd4', 'Nxd4'], isBook: true },
    { eco: 'B33', name: "Sicilian Defense: Sveshnikov Variation", moves: ['e4', 'c5', 'Nf3', 'Nc6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'e5'], isBook: true },
    { eco: 'B35', name: "Sicilian Defense: Accelerated Dragon", moves: ['e4', 'c5', 'Nf3', 'Nc6', 'd4', 'cxd4', 'Nxd4', 'g6'], isBook: true },
    { eco: 'B40', name: "Sicilian Defense: French Variation", moves: ['e4', 'c5', 'Nf3', 'e6'], isBook: true },
    { eco: 'B42', name: "Sicilian Defense: Kan Variation", moves: ['e4', 'c5', 'Nf3', 'e6', 'd4', 'cxd4', 'Nxd4', 'a6'], isBook: true },
    { eco: 'B44', name: "Sicilian Defense: Taimanov Variation", moves: ['e4', 'c5', 'Nf3', 'e6', 'd4', 'cxd4', 'Nxd4', 'Nc6'], isBook: true },
    { eco: 'B50', name: "Sicilian Defense: Modern Variations", moves: ['e4', 'c5', 'Nf3', 'd6'], isBook: true },
    { eco: 'B51', name: "Sicilian Defense: Moscow Variation", moves: ['e4', 'c5', 'Nf3', 'd6', 'Bb5+'], isBook: true },
    { eco: 'B54', name: "Sicilian Defense: Open", moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4'], isBook: true },
    { eco: 'B56', name: "Sicilian Defense: Classical", moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3'], isBook: true },
    { eco: 'B60', name: "Sicilian Defense: Richter-Rauzer", moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'Nc6', 'Bg5'], isBook: true },
    { eco: 'B70', name: "Sicilian Defense: Dragon Variation", moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'g6'], isBook: true },
    { eco: 'B76', name: "Sicilian Dragon: Yugoslav Attack", moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'g6', 'Be3', 'Bg7', 'f3'], isBook: true },
    { eco: 'B80', name: "Sicilian Defense: Scheveningen", moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'e6'], isBook: true },
    { eco: 'B90', name: "Sicilian Defense: Najdorf Variation", moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6'], isBook: true },
    { eco: 'B96', name: "Sicilian Najdorf: English Attack", moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6', 'Be3'], isBook: true },

    // =====================================================
    // C00 - C19: FRENCH DEFENSE
    // =====================================================
    { eco: 'C00', name: "French Defense", moves: ['e4', 'e6'], isBook: true },
    { eco: 'C00', name: "French Defense: Knight Variation", moves: ['e4', 'e6', 'd4', 'd5'], isBook: true },
    { eco: 'C01', name: "French Defense: Exchange Variation", moves: ['e4', 'e6', 'd4', 'd5', 'exd5', 'exd5'], isBook: true },
    { eco: 'C02', name: "French Defense: Advance Variation", moves: ['e4', 'e6', 'd4', 'd5', 'e5'], isBook: true },
    { eco: 'C03', name: "French Defense: Tarrasch Variation", moves: ['e4', 'e6', 'd4', 'd5', 'Nd2'], isBook: true },
    { eco: 'C10', name: "French Defense: Rubinstein Variation", moves: ['e4', 'e6', 'd4', 'd5', 'Nc3', 'dxe4'], isBook: true },
    { eco: 'C11', name: "French Defense: Classical Variation", moves: ['e4', 'e6', 'd4', 'd5', 'Nc3', 'Nf6'], isBook: true },
    { eco: 'C15', name: "French Defense: Winawer Variation", moves: ['e4', 'e6', 'd4', 'd5', 'Nc3', 'Bb4'], isBook: true },

    // =====================================================
    // C20 - C99: OPEN GAMES (1. e4 e5)
    // =====================================================
    { eco: 'C20', name: "King's Pawn Game: Open Game", moves: ['e4', 'e5'], isBook: true },
    { eco: 'C20', name: "Wayward Queen Attack", moves: ['e4', 'e5', 'Qh5'], isBook: false },
    { eco: 'C20', name: "Bongcloud Attack", moves: ['e4', 'e5', 'Ke2'], isBook: false },
    { eco: 'C21', name: "Center Game", moves: ['e4', 'e5', 'd4', 'exd4'], isBook: true },
    { eco: 'C21', name: "Danish Gambit", moves: ['e4', 'e5', 'd4', 'exd4', 'c3'], isBook: true },
    { eco: 'C23', name: "Bishop's Opening", moves: ['e4', 'e5', 'Bc4'], isBook: true },
    { eco: 'C24', name: "Bishop's Opening: Berlin Defense", moves: ['e4', 'e5', 'Bc4', 'Nf6'], isBook: true },
    { eco: 'C25', name: "Vienna Game", moves: ['e4', 'e5', 'Nc3'], isBook: true },
    { eco: 'C26', name: "Vienna Game: Falkbeer Variation", moves: ['e4', 'e5', 'Nc3', 'Nf6'], isBook: true },
    { eco: 'C29', name: "Vienna Gambit", moves: ['e4', 'e5', 'Nc3', 'Nf6', 'f4'], isBook: true },
    { eco: 'C30', name: "King's Gambit", moves: ['e4', 'e5', 'f4'], isBook: true },
    { eco: 'C33', name: "King's Gambit Accepted", moves: ['e4', 'e5', 'f4', 'exf4'], isBook: true },
    { eco: 'C40', name: "King's Knight Opening", moves: ['e4', 'e5', 'Nf3'], isBook: true },
    { eco: 'C40', name: "Latvian Gambit", moves: ['e4', 'e5', 'Nf3', 'f5'], isBook: false },
    { eco: 'C41', name: "Philidor Defense", moves: ['e4', 'e5', 'Nf3', 'd6'], isBook: true },
    { eco: 'C42', name: "Petrov's Defense (Russian Game)", moves: ['e4', 'e5', 'Nf3', 'Nf6'], isBook: true },
    { eco: 'C42', name: "Petrov's Defense: Classical Attack", moves: ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'd6', 'Nf3', 'Nxe4'], isBook: true },
    { eco: 'C44', name: "King's Knight Opening: Normal", moves: ['e4', 'e5', 'Nf3', 'Nc6'], isBook: true },
    { eco: 'C44', name: "Ponziani Opening", moves: ['e4', 'e5', 'Nf3', 'Nc6', 'c3'], isBook: true },
    { eco: 'C45', name: "Scotch Game", moves: ['e4', 'e5', 'Nf3', 'Nc6', 'd4'], isBook: true },
    { eco: 'C45', name: "Scotch Game: Classical", moves: ['e4', 'e5', 'Nf3', 'Nc6', 'd4', 'exd4', 'Nxd4', 'Bc5'], isBook: true },
    { eco: 'C46', name: "Three Knights Opening", moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Nc3'], isBook: true },
    { eco: 'C47', name: "Four Knights Game", moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Nc3', 'Nf6'], isBook: true },
    { eco: 'C48', name: "Four Knights Game: Spanish", moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Nc3', 'Nf6', 'Bb5'], isBook: true },
    { eco: 'C49', name: "Four Knights Game: Double Spanish", moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Nc3', 'Nf6', 'Bb5', 'Bb4'], isBook: true },
    { eco: 'C50', name: "Italian Game", moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'], isBook: true },
    { eco: 'C50', name: "Italian Game: Giuoco Piano", moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5'], isBook: true },
    { eco: 'C50', name: "Italian Game: Giuoco Pianissimo", moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'd3'], isBook: true },
    { eco: 'C51', name: "Italian Game: Evans Gambit", moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'b4'], isBook: true },
    { eco: 'C53', name: "Italian Game: Giuoco Piano Main Line", moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3'], isBook: true },
    { eco: 'C55', name: "Italian Game: Two Knights Defense", moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6'], isBook: true },
    { eco: 'C57', name: "Italian Game: Fried Liver / Knight Attack", moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5'], isBook: true },
    { eco: 'C60', name: "Ruy Lopez (Spanish Opening)", moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'], isBook: true },
    { eco: 'C65', name: "Ruy Lopez: Berlin Defense", moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6'], isBook: true },
    { eco: 'C68', name: "Ruy Lopez: Exchange Variation", moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Bxc6'], isBook: true },
    { eco: 'C70', name: "Ruy Lopez: Morphy Defense", moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6'], isBook: true },
    { eco: 'C78', name: "Ruy Lopez: Morphy Defense (Main)", moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6'], isBook: true },
    { eco: 'C80', name: "Ruy Lopez: Open Variation", moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Nxe4'], isBook: true },
    { eco: 'C84', name: "Ruy Lopez: Closed", moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7'], isBook: true },
    { eco: 'C89', name: "Ruy Lopez: Marshall Attack", moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7', 'Re1', 'b5', 'Bb3', 'O-O', 'c3', 'd5'], isBook: true },

    // =====================================================
    // D00 - D99: CLOSED GAMES & QUEEN'S GAMBIT & GRUNFELD
    // =====================================================
    { eco: 'D00', name: "Queen's Pawn Game: Symmetrical", moves: ['d4', 'd5'], isBook: true },
    { eco: 'D00', name: "Blackmar-Diemer Gambit", moves: ['d4', 'd5', 'e4'], isBook: true },
    { eco: 'D02', name: "Queen's Pawn Game: London System", moves: ['d4', 'd5', 'Bf4'], isBook: true },
    { eco: 'D02', name: "Queen's Pawn Game: Zukertort", moves: ['d4', 'd5', 'Nf3'], isBook: true },
    { eco: 'D02', name: "London System: Main Line", moves: ['d4', 'd5', 'Bf4', 'Nf6', 'e3'], isBook: true },
    { eco: 'D04', name: "Colle System", moves: ['d4', 'd5', 'Nf3', 'Nf6', 'e3'], isBook: true },
    { eco: 'D06', name: "Queen's Gambit", moves: ['d4', 'd5', 'c4'], isBook: true },
    { eco: 'D07', name: "Queen's Gambit: Chigorin Defense", moves: ['d4', 'd5', 'c4', 'Nc6'], isBook: true },
    { eco: 'D10', name: "Slav Defense", moves: ['d4', 'd5', 'c4', 'c6'], isBook: true },
    { eco: 'D12', name: "Slav Defense: Quiet Variation", moves: ['d4', 'd5', 'c4', 'c6', 'Nf3', 'Nf6', 'e3'], isBook: true },
    { eco: 'D15', name: "Slav Defense: Three Knights", moves: ['d4', 'd5', 'c4', 'c6', 'Nf3', 'Nf6', 'Nc3'], isBook: true },
    { eco: 'D17', name: "Slav Defense: Czech Variation", moves: ['d4', 'd5', 'c4', 'c6', 'Nf3', 'Nf6', 'Nc3', 'dxc4', 'a4', 'Bf5'], isBook: true },
    { eco: 'D20', name: "Queen's Gambit Accepted", moves: ['d4', 'd5', 'c4', 'dxc4'], isBook: true },
    { eco: 'D25', name: "Queen's Gambit Accepted: Normal", moves: ['d4', 'd5', 'c4', 'dxc4', 'Nf3', 'Nf6', 'e3'], isBook: true },
    { eco: 'D30', name: "Queen's Gambit Declined", moves: ['d4', 'd5', 'c4', 'e6'], isBook: true },
    { eco: 'D31', name: "Queen's Gambit Declined: Noteboom / Semi-Slav", moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'c6'], isBook: true },
    { eco: 'D32', name: "Queen's Gambit Declined: Tarrasch", moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'c5'], isBook: true },
    { eco: 'D35', name: "Queen's Gambit Declined: Exchange", moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'cxd5', 'exd5'], isBook: true },
    { eco: 'D37', name: "Queen's Gambit Declined: Classical", moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Nf3'], isBook: true },
    { eco: 'D43', name: "Semi-Slav Defense", moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Nf3', 'c6'], isBook: true },
    { eco: 'D45', name: "Semi-Slav Defense (Main)", moves: ['d4', 'd5', 'c4', 'c6', 'Nf3', 'Nf6', 'Nc3', 'e6'], isBook: true },
    { eco: 'D52', name: "Queen's Gambit Declined: Cambridge Springs", moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Bg5', 'Nbd7', 'e3', 'c6', 'Nf3', 'Qa5'], isBook: true },
    { eco: 'D60', name: "Queen's Gambit Declined: Orthodox", moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Bg5', 'Be7', 'e3', 'O-O'], isBook: true },
    { eco: 'D70', name: "Neo-Grünfeld Defense", moves: ['d4', 'Nf6', 'c4', 'g6', 'g3', 'd5'], isBook: true },
    { eco: 'D80', name: "Grünfeld Defense", moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'd5'], isBook: true },
    { eco: 'D85', name: "Grünfeld Defense: Exchange Variation", moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'd5', 'cxd5', 'Nxd5', 'e4', 'Nxc3', 'bxc3'], isBook: true },

    // =====================================================
    // E00 - E99: INDIAN DEFENSES (Catalan, Nimzo, Queen's Indian, King's Indian)
    // =====================================================
    { eco: 'E00', name: "Indian Defense: East Indian / Catalan Setup", moves: ['d4', 'Nf6', 'c4', 'e6'], isBook: true },
    { eco: 'E00', name: "Catalan Opening", moves: ['d4', 'Nf6', 'c4', 'e6', 'g3'], isBook: true },
    { eco: 'E01', name: "Catalan Opening: Closed", moves: ['d4', 'Nf6', 'c4', 'e6', 'g3', 'd5', 'Bg2'], isBook: true },
    { eco: 'E11', name: "Bogo-Indian Defense", moves: ['d4', 'Nf6', 'c4', 'e6', 'Nf3', 'Bb4+'], isBook: true },
    { eco: 'E12', name: "Queen's Indian Defense", moves: ['d4', 'Nf6', 'c4', 'e6', 'Nf3', 'b6'], isBook: true },
    { eco: 'E15', name: "Queen's Indian Defense: Fianchetto", moves: ['d4', 'Nf6', 'c4', 'e6', 'Nf3', 'b6', 'g3'], isBook: true },
    { eco: 'E20', name: "Nimzo-Indian Defense", moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4'], isBook: true },
    { eco: 'E24', name: "Nimzo-Indian Defense: Sämisch", moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4', 'a3'], isBook: true },
    { eco: 'E32', name: "Nimzo-Indian Defense: Classical", moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4', 'Qc2'], isBook: true },
    { eco: 'E46', name: "Nimzo-Indian Defense: Rubinstein", moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4', 'e3'], isBook: true },
    { eco: 'E60', name: "King's Indian Defense", moves: ['d4', 'Nf6', 'c4', 'g6'], isBook: true },
    { eco: 'E61', name: "King's Indian Defense: Normal", moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7'], isBook: true },
    { eco: 'E62', name: "King's Indian Defense: Fianchetto", moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'Nf3', 'O-O', 'g3'], isBook: true },
    { eco: 'E70', name: "King's Indian Defense: Four Pawns / Normal", moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'e4', 'd6'], isBook: true },
    { eco: 'E80', name: "King's Indian Defense: Sämisch", moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'e4', 'd6', 'f3'], isBook: true },
    { eco: 'E90', name: "King's Indian Defense: Classical", moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'e4', 'd6', 'Nf3', 'O-O', 'Be2'], isBook: true },
    { eco: 'E97', name: "King's Indian Defense: Mar del Plata", moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'e4', 'd6', 'Nf3', 'O-O', 'Be2', 'e5', 'O-O', 'Nc6'], isBook: true }
];

function normalizeSanToken(san) {
    if (!san) return '';
    return String(san).replace(/[+#!?]+$/g, '').trim();
}

function detectChessOpening(sanMoves) {
    if (!Array.isArray(sanMoves) || sanMoves.length === 0) {
        return null;
    }

    const normalized = sanMoves.map(normalizeSanToken);
    let bestMatch = null;
    let bestLength = 0;

    for (let i = 0; i < CHESS_OPENINGS.length; i++) {
        const op = CHESS_OPENINGS[i];
        if (op.moves.length > normalized.length) continue;

        let matched = true;
        for (let j = 0; j < op.moves.length; j++) {
            if (normalizeSanToken(op.moves[j]) !== normalized[j]) {
                matched = false;
                break;
            }
        }

        if (matched && op.moves.length >= bestLength) {
            bestLength = op.moves.length;
            bestMatch = op;
        }
    }

    if (!bestMatch) return null;
    return {
        eco: bestMatch.eco,
        name: bestMatch.name,
        matchedLength: bestLength,
        isBook: bestMatch.isBook !== false
    };
}

function isBookMoveAtIndex(sanMoves, moveIdx) {
    if (!Array.isArray(sanMoves) || moveIdx < 0 || moveIdx >= sanMoves.length) return false;
    const prefix = sanMoves.slice(0, moveIdx + 1).map(normalizeSanToken);

    for (let i = 0; i < CHESS_OPENINGS.length; i++) {
        const op = CHESS_OPENINGS[i];
        if (op.isBook === false) continue;
        if (op.moves.length < prefix.length) continue;

        let matched = true;
        for (let j = 0; j < prefix.length; j++) {
            if (normalizeSanToken(op.moves[j]) !== prefix[j]) {
                matched = false;
                break;
            }
        }
        if (matched) return true;
    }
    return false;
}
