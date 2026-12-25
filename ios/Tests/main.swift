import Foundation

let data = try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))
let message = try JSONDecoder().decode(Event.self,from:data)
guard let game = message.state?.game, message.version == 1 else { fatalError("Missing game") }
precondition(game.moves == ["e4","c6"] && game.pieces["c6"] == "bp")
precondition(game.messages.last?.text.contains("Black played c6") == true)
precondition(game.square(0) == "a8" && game.square(63) == "h1")
precondition(game.candidates("g1","f3") == ["g1f3"])
precondition(game.candidates("e4","e6").isEmpty)
precondition(game.clock("w",at:Date()) == "Untimed")
var json = try JSONSerialization.jsonObject(with:data) as! [String:Any]
var state = json["state"] as! [String:Any]
var sample = state["game"] as! [String:Any]
sample["orientation"]="b"
sample["anchor"]=1000
sample["white"]=180000
sample["black"]=175000
sample["control"]="3+2"
let other = try JSONDecoder().decode(Game.self,from:JSONSerialization.data(withJSONObject:sample))
precondition(other.square(0) == "h1" && other.square(63) == "a8")
precondition(other.clock("w",at:Date(timeIntervalSince1970:2)) == "2:59")
precondition(other.clock("b",at:Date(timeIntervalSince1970:2)) == "2:55")
print("PASS Swift decoded the shared game, clocks, legal moves, orientation and Stockfish chat")
