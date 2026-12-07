#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <DHT.h>
#include <math.h>

// Red Wifi 2.4G
const char* SSID= "ALBERTO 7653";
const char* PWD= "0987654321";

// const char* SSID= "D_Charly";
// const char* PWD= "00000002";
// Direccion de la api
const char* API_URL= "http://192.168.137.166:8000/api/lecturas";

// Dispositivo de prueba
const char* CODIGO_DISPOSITIVO= "esp32-aula-01";

// Configuracion de los sensores
#define DHT_PIN 5
#define DHT_TYPE DHT22
#define GAS_PIN 34

#define TRIG_PIN 26
#define ECHO_PIN 25

#define PIR_PIN 35

#define LED_VERDE 4
#define LED_ROJO 18

#define BUZZER 13

//Limites
const float TEMP_MIN= 20.0, TEMP_MAX= 28.0;
const float HUM_MIN= 30.0, HUM_MAX= 65.0;
const float DIST_MIN= 20.0;
const int GAS_MAX= 2755;

const unsigned long INTERVALO_ENVIO= 10000;
unsigned long ultimoEnvio= 0;

DHT dht(DHT_PIN, DHT_TYPE);

bool conectarWiFi(){
  if(WiFi.status()== WL_CONNECTED){
    return true;
  }
  Serial.println("\nConectando al WiFi...");
  WiFi.mode(WIFI_STA);
  WiFi.begin(SSID, PWD);

  unsigned long inicio= millis();

  while(WiFi.status()!= WL_CONNECTED && millis() - inicio < 12000){
    delay(500);
    Serial.print(".");
  }
  Serial.println();

  if(WiFi.status()== WL_CONNECTED){
    Serial.println("===================================");
    Serial.println("         WIFI Conectado.");
    Serial.println("===================================");
    Serial.print("\nDireccion IP del ESP32: ");
    Serial.println(WiFi.localIP());

    Serial.print("Intensidad del WiFi: ");
    Serial.print(WiFi.RSSI());
    Serial.println(" dBm");

    return true;
  }

  Serial.println("ERROR: SIN CONEXION WIFI");
  return false;
}

float medirDistancia(){
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);

  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);

  digitalWrite(TRIG_PIN, LOW);

  unsigned long duracion= pulseIn(ECHO_PIN, HIGH, 30000);

  if(duracion==0){
    return -1;
  }

  float distancia = (duracion*0.0343) / 2;
  return distancia;
}

void enviarDatos(
  float temperatura,
  float humedad,
  float distancia,
  bool movimiento,
  int gas
) {
  Serial.println("\n====== ENVIO DE DATOS ======");

  //Comprobar conexion
  if(WiFi.status()!= WL_CONNECTED) {
    Serial.println("WiFi Desconectado");
    if(!conectarWiFi()) {
      Serial.println("No fue posible enviar la lectura");
      return;
    }
  }

  // Crear el Json
  JsonDocument documento;
  documento["codigo"]= CODIGO_DISPOSITIVO;

  //Mediciones
  JsonObject datos= documento["datos"].to<JsonObject>();

  // Temperatura y humedad
  if(isnan(temperatura) || isnan(humedad)) {
    datos["temperatura_c"]= nullptr;
    datos["humedad_pct"]= nullptr;
  }else{
    datos["temperatura_c"]= temperatura;
    datos["humedad_pct"]= humedad;
  }

  // Distancia
  if(isnan(distancia))
    datos["distancia_cm"]= nullptr;
  else
    datos["distancia_cm"]= distancia;

  //Movimiento
  datos["movimiento"]= movimiento;
  //Gas
  datos["gas_adc"]= gas;

  // Converir a Sring el documento
  String json;
  serializeJson(documento, json);
  Serial.println("JSON GENERADO:");
  Serial.println(json);

  //Conexion http
  WiFiClient cliente;
  HTTPClient http;
  if(!http.begin(cliente, API_URL)){
    Serial.println("ERROR: No se pudo iniciar HTTP");
    return;
  }

  //Configurar encabezados
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Accept", "application/json");

  http.setTimeout(5000);

  //Enviar el json mediante POST
  Serial.println("Enviando la lectura a la API...");
  int codigoHTTP= http.POST(json);

  //Verificar la respuesta
  Serial.print("Codigo HTTP");
  Serial.println(codigoHTTP);

  if(codigoHTTP == 201){
    Serial.println("\n======================");
    Serial.println("    Lectura registrada");
    Serial.println("======================");

    //Mostrar la respuesta de laravel
    String respuesta= http.getString();
    Serial.println(respuesta);

    //Consultar el status devuelto
    JsonDocument resultado;
    DeserializationError error= deserializeJson(resultado, respuesta);

    if(!error){
      const char* status= resultado["status"] | "Desconocido";
      int idLectura= resultado["id_lectura"] | 0;
      Serial.print("ID de lectura: ");
      Serial.println(idLectura);

      Serial.print("Status PostgreSQL: ");
      Serial.println(status);

      JsonArray alertas= resultado["alertas"].as<JsonArray>();

      if(!alertas.isNull()){
        Serial.print("Alertas Registradas: ");
        Serial.println(alertas.size());

        for(JsonObject alerta : alertas){
          const char* descripcion= alerta["descripcion"] | "";
          Serial.print(" - ");
          Serial.println(descripcion);
        }
      }
    }
  }else if(codigoHTTP > 0){
    Serial.print("ERROR EN EL SERVIDOR");
    Serial.println(http.getString());
  }else{
    Serial.print("ERROR DE COMUNICACION: ");
    Serial.println(http.errorToString(codigoHTTP));
  }
  http.end();
}

void aulaNormal(){
  digitalWrite(LED_VERDE, HIGH);
  digitalWrite(LED_ROJO, LOW);

  noTone(BUZZER);

  Serial.println("Estado del aula > Normal. \n Led Verde Encendido");
}

void aulaAlerta(){
  digitalWrite(LED_VERDE, LOW);
  digitalWrite(LED_ROJO, HIGH);
  tone(BUZZER, 1500);
  delay(400);
  noTone(BUZZER);

  Serial.println("ESTADO > Alerta. \n Led Rojo Encendido. \n Buzzer Encendido.");
}


void setup() {
  Serial.begin(115200);
  dht.begin();

  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);

  digitalWrite(TRIG_PIN, LOW);

  pinMode(PIR_PIN, INPUT);
  pinMode(GAS_PIN, INPUT);

  analogReadResolution(12);

  pinMode(LED_VERDE, OUTPUT);
  pinMode(LED_ROJO, OUTPUT);
  pinMode(BUZZER, OUTPUT);

  noTone(BUZZER);
  digitalWrite(LED_ROJO, LOW);
  digitalWrite(LED_VERDE, LOW);

  conectarWiFi();
  ultimoEnvio= millis() - INTERVALO_ENVIO;
  
  Serial.println("MONITOREO INELIGENTE \n\tDEL AULA");

  delay(2500);

}



void loop() {
  bool alerta= false;

  //Comprobar el intervalo
  if(millis()- ultimoEnvio< INTERVALO_ENVIO)
    return;

  ultimoEnvio= millis();

  //dht22
  float temperatura= dht.readTemperature();
  float humedad= dht.readHumidity();
  //WALL-E
  float distancia = medirDistancia();
  //PIR
  bool movimiento = digitalRead(PIR_PIN) == HIGH;
  //Gas
  int gas= analogRead(GAS_PIN);

  float porcentajeGas= (gas/4095.0)*100;

  Serial.println("\n========================\n LECTURA DE SENSORES\n");
  if(isnan(temperatura) || isnan(humedad)) {
    Serial.println("Error: Sensor DHT22");
    alerta= true;

  }else{
    Serial.print("Temperatura: ");
    Serial.print(temperatura);
    Serial.println("°C ");

    Serial.print("Humedad: ");
    Serial.print(humedad);
    Serial.println("% ");

  
    if(temperatura< TEMP_MIN || temperatura> TEMP_MAX){
      Serial.println("ALERTA: Temperatura fuera de rango");
      alerta= true;
    }

    if(humedad< HUM_MIN || humedad> HUM_MAX){
      Serial.println("ALERTA: Humedad fuera de rango");
      alerta= true;
    }

  }

  //Distancia
  Serial.print("Distancia: ");
  Serial.print(distancia);
  Serial.println(" cm");
  if(distancia<0){
    Serial.println("ERROR: WALL-E");
    alerta= true;
  }else if(distancia<= DIST_MIN){
    Serial.println("ALERTA: Objeto demasiado cerca");
    alerta= true;
  }

  //Movimiento
  Serial.print("Movimiento: ");
  // if(movimiento){
  //   Serial.println("Detectado");
  // }else{
  //   Serial.println("No detectado")
  // }
  Serial.println(movimiento? "Detectado": "No detectado");

  //Nivel de gas
  Serial.print("Nivel de gas ADC: ");
  Serial.println(gas);
  Serial.print("Porcentaje de escala: ");
  Serial.print(porcentajeGas, 1);
  Serial.println("%");

  if(gas>=GAS_MAX){
    Serial.println("ALERTA: Nivel de Gas elevado");
    alerta = true;
  }else{
    Serial.println("Nivel de Gas por debajo del umbral");
  }
  
  if(alerta)
    aulaAlerta();
  else
    aulaNormal();

  Serial.println("\n\n++++++++++++++++++++++++++++++++++++++++++++++++++++");
  enviarDatos(temperatura, humedad, distancia, movimiento, gas);
  delay(100);

}
